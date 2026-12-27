import { log } from './company.js';
import '../public/time.js';
import { payslip, frequency, withholding } from './compute.js';
import { applyItems } from './items.js';

const day = /^\d{4}-\d\d-\d\d$/;
const next = d => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const dates = (from, to) => { const out = []; for (let d = from; d <= to && out.length < 62; d = next(d)) out.push(d); return out; };

// Unpaid days and the computed payslip for each active employee in the group. Monthly pay covers calendar days;
// daily and hourly pay covers days present, approved paid leave and unworked regular holidays.
async function unpaid(db, company, group, from, to) {
  const rows = async (q, ...args) => (await db.prepare(q).bind(company, ...args).all()).results;
  const employees = await rows('SELECT * FROM employees WHERE company_id = ? AND active = 1');
  const attendance = await rows('SELECT * FROM attendance WHERE company_id = ? AND work_date BETWEEN ? AND ?', from, to);
  const paid = await rows('SELECT employee_id, work_date FROM paid_days WHERE company_id = ? AND work_date BETWEEN ? AND ?', from, to);
  const leave = await rows("SELECT employee_id, from_date, to_date FROM leave_requests WHERE company_id = ? AND status = 'approved' AND paid = 1 AND from_date <= ? AND to_date >= ?", to, from);
  const setup = await rows("SELECT type, name, details FROM org_items WHERE company_id = ? AND type IN ('pay_group','holiday')");
  const items = await rows(`SELECT i.*, i.principal - COALESCE((SELECT SUM(amount) FROM loan_payments WHERE item_id = i.id), 0) AS balance
    FROM pay_items i WHERE i.company_id = ? AND i.active = 1`);
  const custom = new Map(setup.filter(o => o.type === 'holiday').map(o => [o.name, o.details]));
  const holiday = d => { const text = custom.get(d) ?? globalThis.HOLIDAYS[d] ?? ''; return text.startsWith('Regular') ? 'regular' : text ? 'special' : ''; };
  const freq = frequency(setup.find(o => o.type === 'pay_group' && o.name === group)?.details ?? '1,16');
  const key = x => `${x.employee_id} ${x.work_date}`, done = new Set(paid.map(key)), period = dates(from, to);
  return employees.map(e => ({ ...e, profile: JSON.parse(e.profile || '{}') }))
    .filter(e => e.profile.pay_group === group).map(e => {
      const { date_hired: start, date_separated: end } = e.profile;
      const records = new Map(attendance.filter(a => a.employee_id === e.id && a.review !== 'pending').map(a => [a.work_date, a]));
      const paidLeave = new Set(period.filter(d => leave.some(l => l.employee_id === e.id && d >= l.from_date && d <= l.to_date)));
      const due = period.filter(d => (!start || d >= start) && (!end || d <= end) && (e.pay_type === 'monthly' ||
        records.get(d)?.status === 'present' || (records.get(d)?.status === 'leave' && paidLeave.has(d)) || holiday(d) === 'regular'));
      const days = due.filter(d => !done.has(`${e.id} ${d}`));
      const slip = days.length ? payslip({ employee: e, profile: e.profile, days, records, paidLeave, holiday, freq, share: days.length / period.length }) : null;
      applyItems(slip, items.filter(i => i.employee_id === e.id), days.length / period.length,
        taxable => e.profile.minimum_wage_earner ? 0 : withholding(taxable, freq));
      return { id: e.id, employee_no: e.employee_no, name: e.name, days, already: due.length - days.length, slip };
    });
}

export async function payrunRoutes(req, db, me, json) {
  if (!['admin', 'payroll', 'approver'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id;
  if (req.method === 'GET') return json((await db.prepare(`SELECT r.id, r.pay_group, r.from_date, r.to_date, r.at, r.username, r.voided, r.approved_by,
    COUNT(p.work_date) AS days, COUNT(DISTINCT p.employee_id) AS employees FROM pay_runs r LEFT JOIN paid_days p ON p.run_id = r.id
    WHERE r.company_id = ? GROUP BY r.id ORDER BY r.at DESC LIMIT 30`).bind(company).all()).results);
  const b = await req.json().catch(() => null);
  if (b?.approve) {
    const run = await db.prepare("SELECT * FROM pay_runs WHERE id = ? AND company_id = ? AND voided = 0 AND approved_by = ''").bind(b.approve, company).first();
    if (!run || me.role === 'payroll') return json({ error: 'Only an admin or approver can approve a draft run' }, 403);
    if (run.username === me.username && await db.prepare(
      "SELECT 1 AS x FROM users WHERE company_id = ? AND active = 1 AND role IN ('admin','approver') AND username != ?").bind(company, me.username).first())
      return json({ error: 'Another admin or approver must approve your own run' }, 403);
    await db.prepare('UPDATE pay_runs SET approved_by = ? WHERE id = ?').bind(me.username, run.id).run();
    await log(db, me, 'approve pay run', run.id, `${run.pay_group} ${run.from_date} to ${run.to_date}`);
    return json({ ok: true });
  }
  if (me.role === 'approver') return json({ error: 'Not allowed' }, 403);
  if (b?.void) {
    const run = await db.prepare('SELECT * FROM pay_runs WHERE id = ? AND company_id = ? AND voided = 0').bind(b.void, company).first();
    if (!run) return json({ error: 'Pay run not found' }, 404);
    await db.batch([db.prepare('DELETE FROM paid_days WHERE run_id = ?').bind(run.id),
      db.prepare('DELETE FROM payslips WHERE run_id = ?').bind(run.id),
      db.prepare('DELETE FROM loan_payments WHERE run_id = ?').bind(run.id),
      db.prepare('DELETE FROM thirteenth WHERE run_id = ?').bind(run.id),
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
  const slips = rows.filter(r => r.days.length).map(r => [r.id, JSON.stringify({ name: r.name, employee_no: r.employee_no,
    group: b.group, from: b.from, to: b.to, days: r.days.length, ...r.slip })]);
  const pairs = rows.flatMap(r => r.days.map(d => [r.id, d]));
  if (!pairs.length) return json({ error: 'No unpaid days in this period' }, 400);
  const id = crypto.randomUUID();
  try {
    // One transaction. The primary key on paid_days rejects the whole run if any day is already paid.
    await db.batch([
      db.prepare('INSERT INTO pay_runs (id, company_id, pay_group, from_date, to_date, at, username) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, company, b.group, b.from, b.to, new Date().toISOString(), me.username),
      db.prepare(`INSERT INTO paid_days (company_id, employee_id, work_date, run_id)
        SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), ? FROM json_each(?)`).bind(company, id, JSON.stringify(pairs)),
      db.prepare(`INSERT INTO payslips (run_id, company_id, employee_id, data)
        SELECT ?, ?, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`).bind(id, company, JSON.stringify(slips)),
      db.prepare(`INSERT INTO loan_payments (run_id, item_id, amount)
        SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`)
        .bind(id, JSON.stringify(rows.flatMap(r => (r.slip?.loans ?? []).filter(l => l.kind === 'loan').map(l => [l.id, l.amount]))))
    ]);
  } catch { return json({ error: 'Some days were just paid by someone else. Preview again' }, 409); }
  await log(db, me, 'pay run', id, `${b.group} ${b.from} to ${b.to}: ${pairs.length} days`);
  return json({ ok: true, days: pairs.length });
}
