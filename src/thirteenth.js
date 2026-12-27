import { log } from './company.js';

// 13th month pay = basic pay actually earned in the calendar year, divided by 12.
export async function thirteenthRoutes(req, db, me, json) {
  if (!['admin', 'payroll'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id;
  const b = req.method === 'POST' ? await req.json().catch(() => null) : null;
  const year = String(b?.year ?? new URL(req.url).searchParams.get('year'));
  if (!/^20\d\d$/.test(year)) return json({ error: 'Choose a year' }, 400);
  const { results } = await db.prepare(`SELECT p.employee_id AS id, e.name, e.employee_no,
    SUM(json_extract(p.data, '$.basic') - json_extract(p.data, '$.absences') - json_extract(p.data, '$.lateness')) AS basic,
    EXISTS (SELECT 1 FROM thirteenth t WHERE t.company_id = p.company_id AND t.employee_id = p.employee_id AND t.year = ?) AS paid
    FROM payslips p JOIN pay_runs r ON r.id = p.run_id JOIN employees e ON e.id = p.employee_id
    WHERE p.company_id = ? AND r.voided = 0 AND r.approved_by != '' AND substr(r.to_date, 1, 4) = ? AND json_extract(p.data, '$.thirteenth') IS NULL
    GROUP BY p.employee_id ORDER BY e.name`).bind(year, company, year).all();
  const rows = results.map(r => ({ ...r, amount: Math.max(0, Math.round(r.basic / 12)) }));
  if (!b) return json(rows);
  const due = rows.filter(r => !r.paid && r.amount > 0);
  if (!due.length) return json({ error: 'No unpaid 13th month pay for this year' }, 400);
  const id = crypto.randomUUID(), from = `${year}-01-01`, to = `${year}-12-31`;
  const zero = { overtime: 0, premium: 0, night: 0, absences: 0, lateness: 0, days: 0 };
  const slips = due.map(r => [r.id, JSON.stringify({ name: r.name, employee_no: r.employee_no, group: '13th month', from, to, thirteenth: true,
    ...zero, basic: r.amount, gross: r.amount, net: r.amount, taxable: Math.max(0, r.amount - 9000000),
    deductions: { sss: 0, philhealth: 0, pagibig: 0, tax: 0 }, employer: { sss: 0, philhealth: 0, pagibig: 0 } })]);
  // The primary key on thirteenth stops the same year being paid twice.
  await db.batch([
    db.prepare("INSERT INTO pay_runs (id, company_id, pay_group, from_date, to_date, at, username) VALUES (?, ?, '13th month', ?, ?, ?, ?)")
      .bind(id, company, from, to, new Date().toISOString(), me.username),
    db.prepare(`INSERT INTO thirteenth (company_id, employee_id, year, run_id)
      SELECT ?, json_extract(value, '$[0]'), ?, ? FROM json_each(?)`).bind(company, year, id, JSON.stringify(slips)),
    db.prepare(`INSERT INTO payslips (run_id, company_id, employee_id, data)
      SELECT ?, ?, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`).bind(id, company, JSON.stringify(slips))
  ]);
  await log(db, me, '13th month', id, `${year}: ${due.length} employee(s)`);
  return json({ ok: true, count: due.length });
}
