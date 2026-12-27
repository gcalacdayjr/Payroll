const REPORTS = {
  contributions: { key: 'month', columns: ['employee_no', 'name', 'sss_no', 'sss', 'sss_employer', 'philhealth_no', 'philhealth', 'philhealth_employer',
    'pagibig_no', 'pagibig', 'pagibig_employer', 'tin', 'taxable', 'tax'] },
  bank: { key: 'run', columns: ['bank_name', 'account_no', 'account_name', 'employee_no', 'name', 'net'] },
  annual: { key: 'year', columns: ['employee_no', 'name', 'tin', 'basic', 'gross', 'thirteenth', 'sss', 'philhealth', 'pagibig', 'taxable', 'tax', 'tax_due', 'tax_difference'] }
};
const MONEY = ['sss', 'sss_employer', 'philhealth', 'philhealth_employer', 'pagibig', 'pagibig_employer', 'taxable', 'tax', 'net', 'basic', 'gross', 'thirteenth', 'tax_due', 'tax_difference'];
async function loadReports() {
  for (const id of ['f-employee', 'x-employee']) $(id).replaceChildren(...(await all('employees')).map(e => new Option(e.name, e.id)));
  $('x-result').replaceChildren();
  $('r-month').value ||= localToday().slice(0, 7);
  $('r-year').value ||= localToday().slice(0, 4);
  try {
    const runs = (await call('payruns')).filter(r => !r.voided && r.approved_by);
    $('r-run').replaceChildren(...runs.map(r => new Option(`${r.pay_group}: ${r.from_date} to ${r.to_date}`, r.id)));
  } catch { /* offline: the download buttons explain */ }
}
for (const [name, { key, columns }] of Object.entries(REPORTS)) $('r-' + name).onclick = async () => {
  const button = $('r-' + name), value = $('r-' + key).value;
  try {
    const rows = await call(`reports?${key}=${encodeURIComponent(value)}`);
    if (!rows.length) throw new Error('Nothing approved for that choice');
    downloadCsv(`${name}-${value}.csv`, [columns, ...rows.map(r => columns.map(c => MONEY.includes(c) ? pesos(r[c]) : r[c]))]);
  } catch (err) { blockError(button, err.message); }
};
$('f-upload').onclick = async () => {
  const button = $('f-upload'), file = $('f-file').files[0], year = $('r-year').value;
  try {
    if (!file) throw new Error('Choose the signed PDF');
    if (file.type !== 'application/pdf' || file.size > 1500000) throw new Error('Use a PDF up to 1.5 MB');
    button.disabled = true;
    await call('files', { employee_id: $('f-employee').value, kind: '2316', name: `Form-2316-${year}.pdf`, mime: file.type, data: await base64(file) });
    $('f-file').value = '';
    toast('Form 2316 released to the employee');
  } catch (err) { blockError(button, err.message); }
  button.disabled = false;
};
$('x-show').onclick = async () => {
  try {
    const r = await call('finalpay?employee_id=' + encodeURIComponent($('x-employee').value));
    $('x-result').replaceChildren(...[[`Unpaid 13th month (${r.year})`, r.thirteenth], [`Unused ${r.leaveName}: ${r.leaveDays} day(s)`, r.leavePay],
      ['Less loan balance', r.loans], [r.taxAdjust < 0 ? 'Tax refund' : 'Less tax still due', Math.abs(r.taxAdjust)], ['Total, excluding unpaid salary', r.total]]
      .map(([label, value]) => item(`${label}: ${peso(value)}`)));
  } catch (err) { blockError($('x-show'), err.message); }
};
$('backup').onclick = async () => {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await call('backup'))], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `payroll-backup-${localToday()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) { blockError($('backup'), err.message); }
};
