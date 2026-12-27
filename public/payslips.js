let slipRun = null;
const LINES = [['basic', 'Basic'], ['overtime', 'Overtime'], ['premium', 'Holiday and rest day'], ['night', 'Night differential'],
  ['absences', 'Less absences'], ['lateness', 'Less late and undertime'], ['allowances', 'Allowances'], ['gross', 'Gross pay']];
function slipCard(s) {
  const box = el('details', '', 'section');
  box.append(el('summary', `${slipRun ? s.name : `${s.from} to ${s.to}`} · net ${peso(s.net)}`));
  const rows = [...LINES.map(([k, label]) => [label, s[k] ?? 0]), ['SSS', s.deductions.sss], ['PhilHealth', s.deductions.philhealth],
    ['Pag-IBIG', s.deductions.pagibig], ['Withholding tax', s.deductions.tax], ...(s.loans ?? []).map(l => [l.name, l.amount]), ['Net pay', s.net]];
  for (const [label, value] of rows) {
    const row = el('div', '', 'info');
    row.append(el('span', label), el('b', peso(value)));
    box.append(row);
  }
  if (slipRun && session().role !== 'approver') {
    const b = el('button', 'Email payslip');
    b.onclick = async () => {
      b.disabled = true;
      try { await call('payslips', { run: s.run_id, employee: s.employee_id }); toast(`Payslip sent to ${s.name}`); }
      catch (err) { blockError(b, err.message); }
      b.disabled = false;
    };
    box.append(b);
  }
  return box;
}
async function loadSlips() {
  try {
    const slips = await call('payslips' + (slipRun ? '?run=' + encodeURIComponent(slipRun) : ''));
    $('slips').replaceChildren(...slips.map(slipCard));
    if (!slips.length) $('slips').replaceChildren(el('p', 'No payslips yet.', 'empty'));
  } catch { $('slips').replaceChildren(el('p', 'Connect to the internet to view payslips.', 'empty')); }
}
