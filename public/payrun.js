// Pay runs need a connection, so two devices can never pay the same day.
let groups = [], offset = null;
const current = () => ({ group: $('run-group').value, from: $('run-from').value, to: $('run-to').value });
function setPeriod(day) {
  const scheme = groups.find(g => g.name === $('run-group').value)?.details;
  if (scheme) [$('run-from').value, $('run-to').value] = periodOf(scheme, day);
  clearPreview();
}
function clearPreview() { $('run-preview').replaceChildren(); $('run-pay').hidden = true; }
async function loadRuns() {
  clearPreview();
  try {
    groups = (await call('org')).filter(o => o.type === 'pay_group');
    const chosen = runPreset?.group ?? $('run-group').value;
    $('run-group').replaceChildren(...groups.map(g => new Option(g.name)));
    if (groups.some(g => g.name === chosen)) $('run-group').value = chosen;
    setPeriod(runPreset?.day ?? localToday());
    runPreset = null;
    if (!groups.length) $('run-preview').replaceChildren(item('Add a pay group under Company Setup first.'));
    const mayPay = session().role !== 'approver';
    $('run-form').hidden = !mayPay;
    $('runs').replaceChildren(...(await call('payruns')).map(r => {
      const li = item(`${r.pay_group}: ${r.from_date} to ${r.to_date} · ${r.voided ? 'VOIDED' : `${r.employees} employee(s), ${r.days} day(s), ${r.approved_by ? 'approved' : 'DRAFT'}`} · ${r.username} `);
      if (!r.voided) {
        const view = el('button', 'Payslips');
        view.onclick = () => { slipRun = r.id; open_('payslips'); };
        li.append(view);
      }
      if (!r.voided && !r.approved_by && ['admin', 'approver'].includes(session().role)) {
        const ok = el('button', 'Approve');
        ok.onclick = async () => {
          try { await call('payruns', { approve: r.id }); toast('Pay run approved'); loadRuns(); } catch (err) { blockError(ok, err.message); }
        };
        li.append(ok);
      }
      if (mayPay && !r.voided) {
        const b = el('button', 'Void');
        b.onclick = async () => {
          if (!confirm('Void this pay run? Its days can then be paid again.')) return;
          try { await call('payruns', { void: r.id }); loadRuns(); toast('Pay run voided'); } catch (err) { blockError(b, err.message); }
        };
        li.append(b);
      }
      return li;
    }));
  } catch { $('runs').replaceChildren(item('Connect to the internet to use pay runs.')); }
}
$('run-group').onchange = () => setPeriod(localToday());
$('run-prev').onclick = () => setPeriod(shift($('run-from').value, -1));
$('run-next').onclick = () => setPeriod(shift($('run-to').value, 1));
$('run-from').onchange = $('run-to').onchange = clearPreview;
$('run-form').onsubmit = async ev => {
  ev.preventDefault();
  try {
    if (await dirty()) throw new Error('Upload waiting changes first');
    const rows = await call('payruns', { ...current(), preview: true });
    $('run-preview').replaceChildren(...rows.map(r => item(
      `${r.name} · ${r.employee_no}: ${r.days} day(s) to pay${r.already ? `, ${r.already} already paid (left out)` : ''}` +
      (r.slip?.workdays ? ` · ${r.slip.workdays} workday(s), ${r.slip.absent} absent${r.slip.unrecorded ? `, ${r.slip.unrecorded} NOT RECORDED (paid as present)` : ''}` : '') +
      (r.slip ? ` · gross ${peso(r.slip.gross)} · deductions ${peso(r.slip.gross - r.slip.net)} · net ${peso(r.slip.net)}` : ''))));
    if (!rows.length) $('run-preview').replaceChildren(item('No active employees are in this pay group. Set Pay group under Employees, Employment tab.'));
    $('run-pay').hidden = !rows.some(r => r.days);
  } catch (err) { formError($('run-form'), err.message); }
};
$('run-pay').onclick = async () => {
  if (!confirm('Create this draft pay run? Its days are reserved until you void it.')) return;
  $('run-pay').disabled = true;
  try { const r = await call('payruns', current()); await loadRuns(); toast(`${r.days} day(s) marked as paid`); }
  catch (err) { blockError($('run-pay'), err.message); }
  $('run-pay').disabled = false;
};
