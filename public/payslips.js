let slipRun = null;
const LINES = [['basic', 'Basic'], ['overtime', 'Overtime'], ['premium', 'Holiday and rest day'], ['night', 'Night differential'],
  ['absences', 'Less absences'], ['lateness', 'Less late and undertime'], ['allowances', 'Allowances'], ['gross', 'Gross pay']];
function slipCard(s) {
  const box = el('details', '', 'section');
  box.append(el('summary', `${slipRun ? s.name : `${s.from} to ${s.to}`} · net ${peso(s.net)}`));
  const rows = [...LINES.map(([k, label]) => [label, s[k] ?? 0]), ['SSS', s.deductions.sss], ['PhilHealth', s.deductions.philhealth],
    ['Pag-IBIG', s.deductions.pagibig], ['Withholding tax', s.deductions.tax], ...(s.loans ?? []).map(l => [l.name, l.amount]), ['Net pay', s.net]];
  if (s.workdays) box.append(el('p', `Monday to Friday: ${s.workdays} workday(s), ${s.absent} absent`));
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
    if (slipRun && slips.length) {
      const b = el('button', 'Download register (CSV)', 'primary w-full');
      b.onclick = () => registerCsv(slips);
      $('slips').prepend(b);
      if (session().role !== 'approver') {
        const mail = el('button', 'Email all payslips', 'w-full');
        mail.onclick = async () => {
          if (!confirm(`Email ${slips.length} payslip(s)?`)) return;
          mail.disabled = true;
          let sent = 0;
          const failed = [];
          for (const s of slips) {
            try { await call('payslips', { run: s.run_id, employee: s.employee_id }); sent++; } catch (err) { failed.push(`${s.name}: ${err.message}`); }
          }
          toast(`${sent} payslip(s) sent`);
          if (failed.length) blockError(mail, `Not sent: ${failed.join('; ')}`);
          mail.disabled = false;
        };
        b.after(mail);
      }
    }
    if (!slips.length) $('slips').replaceChildren(el('p', 'No payslips yet.', 'empty'));
  } catch { $('slips').replaceChildren(el('p', 'Connect to the internet to view payslips.', 'empty')); }
}

// CSV text safe to open in a spreadsheet: a leading = + - @ is not run as a formula.
function downloadCsv(name, rows) {
  const cell = v => { const s = String(v ?? ''); return `"${(typeof v === 'string' && /^[=+\-@]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`; };
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const pesos = c => (c ?? 0) / 100;
function registerCsv(slips) {
  downloadCsv(`register-${slips[0].from}-${slips[0].to}.csv`, [['Employee no.', 'Name', 'Days', 'Basic', 'Overtime', 'Premium', 'Night', 'Absences', 'Late/undertime',
    'Allowances', 'Gross', 'SSS', 'PhilHealth', 'Pag-IBIG', 'Tax', 'Loans and deductions', 'Net'],
    ...slips.map(s => [s.employee_no, s.name, s.days, ...['basic', 'overtime', 'premium', 'night', 'absences', 'lateness', 'allowances', 'gross'].map(k => pesos(s[k])),
      ...['sss', 'philhealth', 'pagibig', 'tax'].map(k => pesos(s.deductions[k])), pesos((s.loans ?? []).reduce((n, l) => n + l.amount, 0)), pesos(s.net)])]);
}
