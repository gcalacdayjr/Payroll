import { log } from './company.js';

const day = /^\d{4}-\d\d-\d\d$/;
const next = d => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const dates = (from, to) => { const out = []; for (let d = from; d <= to && out.length < 62; d = next(d)) out.push(d); return out; };

// Days still unpaid for each active employee in the group. Monthly pay covers calendar days;
// daily and hourly pay covers days marked present.
async function unpaid(db, company, group, from, to) {
  const all = async q => (await db.prepare(q).bind(...[company, from, to].slice(0, q.split('?').length - 1)).all()).results;
  const [employees, present, paid] = [
    await all('SELECT id, employee_no, name, pay_type, profile FROM employees WHERE company_id = ? AND active = 1'),
    await all("SELECT employee_id, work_date FROM attendance WHERE company_id = ? AND work_date BETWEEN ? AND ? AND status = 'present' AND review != 'pending'"),
    await all('SELECT employee_id, work_date FROM paid_days WHERE company_id = ? AND work_date BETWEEN ? AND ?')
  ];
  const key = x => `${x.employee_id} ${x.work_date}`, done = new Set(paid.map(key)), worked = new Set(present.map(key));
  return employees.map(e => ({ ...e, profile: JSON.parse(e.profile || '{}') }))
    .filter(e => e.profile.pay_group === group).map(e => {
      const { date_hired: start, date_separated: end } = e.profile;
      const due = dates(from, to).filter(d => (!start || d >= start) && (!end || d <= end) &&
        (e.pay_type === 'monthly' || worked.has(`${e.id} ${d}`)));
      const days = due.filter(d => !done.has(`${e.id} ${d}`));
      return { id: e.id, employee_no: e.employee_no, name: e.name, days, already: due.length - days.length };
    });
}

export async function payrunRoutes(req, db, me, json) {
  if (!['admin', 'payroll', 'approver'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id;
  if (req.method === 'GET') return json((await db.prepare(`SELECT r.id, r.pay_group, r.from_date, r.to_date, r.at, r.username, r.voided,
    COUNT(p.work_date) AS days, COUNT(DISTINCT p.employee_id) AS employees FROM pay_runs r LEFT JOIN paid_days p ON p.run_id = r.id
    WHERE r.company_id = ? GROUP BY r.id ORDER BY r.at DESC LIMIT 30`).bind(company).all()).results);
  if (me.role === 'approver') return json({ error: 'Not allowed' }, 403);
  const b = await req.json().catch(() => null);
  if (b?.void) {
    const run = await db.prepare('SELECT * FROM pay_runs WHERE id = ? AND company_id = ? AND voided = 0').bind(b.void, company).first();
    if (!run) return json({ error: 'Pay run not found' }, 404);
    await db.batch([db.prepare('DELETE FROM paid_days WHERE run_id = ?').bind(run.id),
      db.prepare('UPDATE pay_runs SET voided = 1 WHERE id = ?').bind(run.id)]);
    await log(db, me, 'void pay run', run.id, `${run.pay_group} ${run.from_date} to ${run.to_date}`);
    return json({ ok: true });
  }
  if (!b?.group || !day.test(b.from) || !day.test(b.to) || b.from > b.to || Date.parse(b.to) - Date.parse(b.from) > 61 * 86400000)
    return json({ error: 'Choose a pay group and a period of up to 62 days' }, 400);
  const rows = await unpaid(db, company, b.group, b.from, b.to);
  if (await db.prepare(`SELECT 1 AS x FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE a.company_id = ?
      AND a.review = 'pending' AND a.work_date BETWEEN ? AND ? AND json_extract(e.profile, '$.pay_group') = ?`)
      .bind(company, b.from, b.to, b.group).first())
    return json({ error: 'Approve or reject the pending attendance for this period first' }, 409);
  if (b.preview) return json(rows.map(({ days, ...r }) => ({ ...r, days: days.length })));
  const pairs = rows.flatMap(r => r.days.map(d => [r.id, d]));
  if (!pairs.length) return json({ error: 'No unpaid days in this period' }, 400);
  const id = crypto.randomUUID();
  try {
    // One transaction. The primary key on paid_days rejects the whole run if any day is already paid.
    await db.batch([
      db.prepare('INSERT INTO pay_runs (id, company_id, pay_group, from_date, to_date, at, username) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, company, b.group, b.from, b.to, new Date().toISOString(), me.username),
      db.prepare(`INSERT INTO paid_days (company_id, employee_id, work_date, run_id)
        SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), ? FROM json_each(?)`).bind(company, id, JSON.stringify(pairs))
    ]);
  } catch { return json({ error: 'Some days were just paid by someone else. Preview again' }, 409); }
  await log(db, me, 'pay run', id, `${b.group} ${b.from} to ${b.to}: ${pairs.length} days`);
  return json({ ok: true, days: pairs.length });
}
