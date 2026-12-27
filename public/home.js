// The payroll cycle for one pay group and period, in the order the work is done.
let homeGroups = [], homeFrom = '', homeTo = '', runPreset = null;
function homePeriod(day) {
  const scheme = homeGroups.find(g => g.name === $('home-group').value)?.details;
  if (scheme) [homeFrom, homeTo] = periodOf(scheme, day);
  $('home-period').textContent = scheme ? `${nice(homeFrom)} – ${nice(homeTo, { year: 'numeric' })}` : '';
  loadSteps();
}
function openAttendance() {
  const scheme = homeGroups.find(g => g.name === $('home-group').value).details;
  const listed = [...$('scheme').options].some(o => o.value === scheme);
  $('scheme').value = listed ? scheme : 'custom';
  $('from').value = homeFrom;
  $('to').value = homeTo;
  anchor = homeFrom;
  $('custom').hidden = listed;
  $('stepper').hidden = !listed;
  open_('attendance');
}
function openRun() {
  runPreset = { group: $('home-group').value, day: homeFrom };
  open_('payruns');
}
function step(number, title, detail, done, actions) {
  const card = el('li', '', 'card step');
  card.dataset.done = done;
  const head = el('div', '', 'step-head');
  head.append(el('span', done ? '✓' : String(number), 'num-dot'), el('h3', title));
  const buttons = el('div', '', 'actions');
  for (const [label, run, roles] of actions) {
    if (!roles.includes(session().role)) continue;
    const b = el('button', label);
    b.type = 'button';
    b.onclick = run;
    buttons.append(b);
  }
  card.append(head, el('p', detail), buttons);
  return card;
}
async function loadSteps() {
  const group = $('home-group').value;
  if (!group) return;
  try {
    const s = await call(`workflow?group=${encodeURIComponent(group)}&from=${homeFrom}&to=${homeTo}`);
    if (group !== $('home-group').value) return;
    const all3 = ['admin', 'hr', 'payroll'], time = ['admin', 'hr', 'payroll', 'approver'], pay = ['admin', 'payroll', 'approver'];
    $('steps').replaceChildren(
      step(1, 'Employees', `${s.members} in this pay group${s.unassigned ? `, ${s.unassigned} with no pay group` : ''}`,
        s.members > 0 && !s.unassigned, [['Open employees', () => open_('employees'), time]]),
      step(2, 'Attendance', s.missing ? `${s.missing} daily or hourly employee(s) with no attendance` : 'Check lates, absences and overtime',
        s.members > 0 && !s.missing, [['Review attendance', openAttendance, time], ['Daily entry', () => open_('daily'), ['admin', 'hr']]]),
      step(3, 'Approvals', `${s.reviews} overtime or correction(s) and ${s.leave} leave request(s) waiting`, !s.reviews && !s.leave,
        [['Approve time', () => open_('approvals'), ['admin', 'approver']], ['Leave', () => open_('leave'), ['admin', 'hr', 'approver']]]),
      step(4, 'Adjustments', 'Loans, allowances and deductions, if anything changed', !!s.run,
        [['Loans and allowances', () => open_('items'), all3]]),
      step(5, 'Pay run', s.run ? 'A run exists for this period' : 'Preview the amounts, then create the draft', !!s.run,
        [['Open pay run', openRun, pay]]),
      step(6, 'Approve', !s.run ? 'Create the pay run first' : s.run.approved ? 'Approved' : 'The draft is waiting for approval', !!s.run?.approved,
        s.run && !s.run.approved ? [['Review and approve', openRun, ['admin', 'approver']]] : []),
      step(7, 'Release', 'Send payslips, then get the bank list and contribution totals', false,
        s.run?.approved ? [['Payslips', () => { slipRun = s.run.id; open_('payslips'); }, pay], ['Reports', () => open_('reports'), ['admin', 'payroll']]] : []));
  } catch { $('steps').replaceChildren(el('li', 'Connect to the internet to see the payroll checklist.', 'empty')); }
}
async function loadHome() {
  try {
    homeGroups = (await call('org')).filter(o => o.type === 'pay_group');
  } catch { homeGroups = orgList().filter(o => o.type === 'pay_group'); }
  const chosen = $('home-group').value || localStorage.getItem('homeGroup');
  $('home-group').replaceChildren(...homeGroups.map(g => new Option(g.name)));
  if (homeGroups.some(g => g.name === chosen)) $('home-group').value = chosen;
  $('home-bar').hidden = !homeGroups.length;
  if (homeGroups.length) return homePeriod(homeFrom || localToday());
  const first = step(1, 'Set up a pay group', 'A pay group sets the cut-off dates. Add one, then assign employees to it.', false,
    [['Open company setup', () => open_('company', 'org'), ['admin', 'hr', 'payroll']]]);
  $('steps').replaceChildren(first);
}
$('home-group').onchange = () => { localStorage.setItem('homeGroup', $('home-group').value); homePeriod(localToday()); };
$('home-prev').onclick = () => homePeriod(shift(homeFrom, -1));
$('home-next').onclick = () => homePeriod(shift(homeTo, 1));
