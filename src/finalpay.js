import { RATES, annualTax, workDaysPerYear } from './compute.js';
import { reportRoutes } from './reports.js';

// A worksheet for a leaving employee. It computes and shows; it pays nothing.
export async function finalPayRoutes(req, db, me, json) {
  if (!['admin', 'payroll'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id, id = new URL(req.url).searchParams.get('employee_id') ?? '';
  const e = await db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').bind(id, company).first();
  if (!e) return json({ error: 'Choose an employee' }, 400);
  const profile = JSON.parse(e.profile || '{}');
  const year = (profile.date_separated || new Date(Date.now() + 8 * 3600000).toISOString()).slice(0, 4);
  const totals = await (await reportRoutes(new Request(`https://x/?year=${year}`), db, me, x => Response.json(x))).json();
  const t = totals.find(r => r.id === e.id) ?? { basic_earned: 0, thirteenth: 0, taxable: 0, tax: 0 };
  const type = await db.prepare("SELECT name, details FROM org_items WHERE company_id = ? AND type = 'leave' AND details NOT LIKE '%unpaid' ORDER BY name LIMIT 1").bind(company).first();
  const leaveName = type?.name ?? 'Service incentive leave', entitled = type ? +type.details.split(' ')[0] : 5;
  const used = await db.prepare(`SELECT COALESCE(SUM(days), 0) AS days FROM leave_requests WHERE company_id = ? AND employee_id = ? AND type = ?
    AND status = 'approved' AND substr(from_date, 1, 4) = ?`).bind(company, id, leaveName, year).first();
  const factor = workDaysPerYear(e.pay_type, profile);
  const daily = e.pay_type === 'daily' ? e.rate_centavos : e.pay_type === 'hourly' ? e.rate_centavos * 8 : e.rate_centavos * 12 / factor;
  const leaveDays = Math.max(0, entitled - used.days);
  const thirteenth = Math.max(0, Math.round(t.basic_earned / 12) - t.thirteenth);
  const loans = (await db.prepare(`SELECT COALESCE(SUM(principal - COALESCE((SELECT SUM(amount) FROM loan_payments WHERE item_id = i.id), 0)), 0) AS due
    FROM pay_items i WHERE company_id = ? AND employee_id = ? AND kind = 'loan' AND active = 1`).bind(company, id).first()).due;
  const taxable = t.taxable + Math.max(0, t.thirteenth + thirteenth - 9000000) - Math.max(0, t.thirteenth - 9000000);
  const taxDue = profile.minimum_wage_earner ? 0 : annualTax(taxable, RATES[0]);
  const leavePay = Math.round(daily * leaveDays), taxAdjust = taxDue - t.tax;
  return json({ name: e.name, year, leaveName, leaveDays, leavePay, thirteenth, loans, taxAdjust, total: thirteenth + leavePay - loans - taxAdjust });
}
