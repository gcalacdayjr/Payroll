import { sendMail } from './files.js';
import { log } from './company.js';

const peso = c => 'PHP ' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const slipText = s => [`Payslip for ${s.name} (${s.employee_no})`, `Period: ${s.from} to ${s.to}, ${s.days} day(s)`, '',
  ...(s.workdays ? [`Workdays (Mon-Fri): ${s.workdays}, absent: ${s.absent}`] : []), `Basic: ${peso(s.basic)}`, `Overtime: ${peso(s.overtime)}`, `Holiday and rest day premium: ${peso(s.premium)}`, `Night differential: ${peso(s.night)}`,
  `Less absences: ${peso(s.absences)}`, `Less late and undertime: ${peso(s.lateness)}`, `Allowances: ${peso(s.allowances ?? 0)}`, `Gross pay: ${peso(s.gross)}`, '',
  `SSS: ${peso(s.deductions.sss)}`, `PhilHealth: ${peso(s.deductions.philhealth)}`, `Pag-IBIG: ${peso(s.deductions.pagibig)}`,
  `Withholding tax: ${peso(s.deductions.tax)}`,
  ...(s.loans ?? []).map(l => `${l.name}: ${peso(l.amount)}`), '', `Net pay: ${peso(s.net)}`].join('\n');

// Employees see and receive only their own. Admin and payroll see a whole run and can email it.
export async function payslipRoutes(req, db, me, json) {
  const company = me.company_id, staff = ['admin', 'payroll', 'approver'].includes(me.role);
  if (req.method === 'GET') {
    const run = new URL(req.url).searchParams.get('run');
    const filter = staff && run ? ['p.run_id = ?', run] : ['p.employee_id = ?', me.employee_id ?? ''];
    const { results } = await db.prepare(`SELECT p.run_id, p.employee_id, p.data FROM payslips p JOIN pay_runs r ON r.id = p.run_id
      WHERE p.company_id = ? AND r.voided = 0 AND (r.approved_by != '' OR ${staff && run ? 1 : 0}) AND ${filter[0]} ORDER BY r.to_date DESC LIMIT 200`).bind(company, filter[1]).all();
    return json(results.map(r => ({ run_id: r.run_id, employee_id: r.employee_id, ...JSON.parse(r.data) })));
  }
  if (!['admin', 'payroll'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const b = await req.json().catch(() => null);
  const row = await db.prepare(`SELECT p.data, e.profile FROM payslips p JOIN employees e ON e.id = p.employee_id
    JOIN pay_runs r ON r.id = p.run_id WHERE p.company_id = ? AND p.run_id = ? AND p.employee_id = ? AND r.voided = 0 AND r.approved_by != ''`)
    .bind(company, b?.run ?? '', b?.employee ?? '').first();
  if (!row) return json({ error: 'Payslip not found' }, 404);
  const to = JSON.parse(row.profile || '{}').email;
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to ?? '')) return json({ error: 'No valid email in the 201 file' }, 400);
  const slip = JSON.parse(row.data);
  try { await sendMail(db, company, { to, subject: `Payslip ${slip.from} to ${slip.to}`, body: slipText(slip) }); }
  catch (err) { return json({ error: err.message }, 502); }
  await log(db, me, 'payslip emailed', b.employee, `${slip.from} to ${slip.to}`);
  return json({ ok: true });
}
