async function loadThirteenth() {
  const year = $('t-year').value ||= localToday().slice(0, 4);
  $('t-pay').hidden = true;
  try {
    const rows = await call('thirteenth?year=' + encodeURIComponent(year));
    $('t-list').replaceChildren(...rows.map(r => item(`${r.name} · basic earned ${peso(r.basic)} · 13th month ${peso(r.amount)}` +
      (r.paid ? ' · already in a run' : '') + (r.amount > 9000000 ? ' · over ₱90,000: the excess is taxable' : ''))));
    if (!rows.length) $('t-list').replaceChildren(item('No approved pay runs for this year.'));
    $('t-pay').hidden = !rows.some(r => !r.paid && r.amount > 0);
  } catch { $('t-list').replaceChildren(item('Connect to the internet to see 13th month pay.')); }
}
$('t-year').onchange = loadThirteenth;
$('t-pay').onclick = async () => {
  if (!confirm('Create a draft 13th month pay run?')) return;
  try {
    const r = await call('thirteenth', { year: $('t-year').value });
    toast(`Draft created for ${r.count} employee(s). Approve it under Pay Runs`);
    loadThirteenth();
  } catch (err) { blockError($('t-pay'), err.message); }
};
