import { annualTax } from './compute.js';

// Totals from approved pay runs, for remittance, bank and year-end worksheets.
export async function reportRoutes(req, db, me, json) {
  if (!['admin', 'payroll'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const q = new URL(req.url).searchParams, month = q.get('month'), year = q.get('year'), run = q.get('run');
  // A month or year is chosen by the period's end date.
  const [filter, value] = run ? ['r.id = ?', run] : /^20\d\d-\d\d$/.test(month) ? ['substr(r.to_date, 1, 7) = ?', month]
    : /^20\d\d$/.test(year) ? ['substr(r.to_date, 1, 4) = ?', year] : [];
  if (!filter) return json({ error: 'Choose a month, year or pay run' }, 400);
  const sum = path => `COALESCE(SUM(json_extract(p.data, '$.${path}')), 0)`;
  const { results } = await db.prepare(`SELECT e.id, e.employee_no, e.name, e.profile,
    COALESCE(SUM(CASE WHEN json_extract(p.data, '$.thirteenth') IS NULL THEN json_extract(p.data, '$.basic') - json_extract(p.data, '$.absences') - json_extract(p.data, '$.lateness') END), 0) AS basic_earned, ${sum('basic')} AS basic, ${sum('gross')} AS gross,
    ${sum('taxable')} AS taxable, ${sum('net')} AS net, ${sum('deductions.sss')} AS sss, ${sum('employer.sss')} AS sss_employer,
    ${sum('deductions.philhealth')} AS philhealth, ${sum('employer.philhealth')} AS philhealth_employer,
    ${sum('deductions.pagibig')} AS pagibig, ${sum('employer.pagibig')} AS pagibig_employer, ${sum('deductions.tax')} AS tax,
    COALESCE(SUM(CASE WHEN json_extract(p.data, '$.thirteenth') THEN json_extract(p.data, '$.gross') END), 0) AS thirteenth
    FROM payslips p JOIN pay_runs r ON r.id = p.run_id JOIN employees e ON e.id = p.employee_id
    WHERE p.company_id = ? AND r.voided = 0 AND r.approved_by != '' AND ${filter} GROUP BY p.employee_id ORDER BY e.name`)
    .bind(me.company_id, value).all();
  return json(results.map(({ profile, ...r }) => {
    const p = JSON.parse(profile || '{}');
    const tax_due = year ? (p.minimum_wage_earner ? 0 : annualTax(r.taxable)) : undefined;
    return { ...r, tax_due, tax_difference: year ? tax_due - r.tax : undefined, sss_no: p.sss_no ?? '', philhealth_no: p.philhealth_no ?? '', pagibig_no: p.pagibig_no ?? '', tin: p.tin ?? '',
      bank_name: p.bank_name ?? '', account_name: p.account_name ?? '', account_no: p.account_no ?? '' };
  }));
}
