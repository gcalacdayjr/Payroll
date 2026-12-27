// Full-screen app drawer. Back arrow and the phone's back button return through history.
const EDITORS = ['admin', 'hr', 'payroll'], STAFF = [...EDITORS, 'approver', 'manager', 'timekeeper'];
const ICONS = {
  add: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 7M18 14a7 7 0 0 1 4 7',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  building: 'M4 21V4h10v17M14 10h6v11M2 21h20M8 8h2M8 12h2M8 16h2',
  shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4',
  upload: 'M7 18a5 5 0 1 1 1-10 6 6 0 0 1 11 3 4 4 0 0 1-1 7M12 21v-8M9 16l3-3 3 3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  card: 'M3 5h18v14H3zM7 10h4M7 14h10'
};
// Grouped in the order of the payroll cycle: set up, people, time, pay, then after pay.
const PAY = ['admin', 'payroll', 'approver'];
const tile = (group, label, icon, color, roles, run) => [group, label, icon, color, roles, run];
const go = (name, section) => () => open_(name, section);
const TILES = [
  tile('1. Set up', 'Company Setup', 'building', 'bg-orange-100 text-orange-700', EDITORS, go('company', 'org')),
  tile('1. Set up', 'Manage Users', 'shield', 'bg-green-100 text-green-700', ['admin', 'hr'], go('users')),
  tile('1. Set up', 'Email and Files', 'mail', 'bg-rose-100 text-rose-700', ['admin'], go('company', 'scripts')),
  tile('2. People', 'Add employee', 'add', 'bg-blue-100 text-blue-700', EDITORS, () => { open_('employees'); $('add').click(); }),
  tile('2. People', 'Employees', 'people', 'bg-purple-100 text-purple-700', [...EDITORS, 'approver'], go('employees')),
  tile('2. People', 'Loans and Allowances', 'card', 'bg-orange-100 text-orange-700', EDITORS, go('items')),
  tile('3. Time and leave', 'Attendance', 'calendar', 'bg-indigo-100 text-indigo-700', STAFF, go('attendance')),
  tile('3. Time and leave', 'Daily Entry', 'clock', 'bg-purple-100 text-purple-700', ['admin', 'hr', 'manager', 'timekeeper'], go('daily')),
  tile('3. Time and leave', 'Leave', 'calendar', 'bg-green-100 text-green-700', ['admin', 'hr', 'approver', 'manager', 'employee'], go('leave')),
  tile('3. Time and leave', 'Approvals', 'shield', 'bg-amber-100 text-amber-700', ['admin', 'approver'], go('approvals')),
  tile('4. Payroll', 'Payroll Checklist', 'clock', 'bg-blue-100 text-blue-700', [...PAY, 'hr'], go('home')),
  tile('4. Payroll', 'Pay Runs', 'card', 'bg-green-100 text-green-700', PAY, go('payruns')),
  tile('4. Payroll', 'Payslips', 'card', 'bg-blue-100 text-blue-700', ['admin', 'payroll', 'employee'], () => { slipRun = null; open_('payslips'); }),
  tile('5. After payroll', 'Reports', 'clock', 'bg-indigo-100 text-indigo-700', ['admin', 'payroll'], go('reports')),
  tile('5. After payroll', '13th Month', 'card', 'bg-rose-100 text-rose-700', ['admin', 'payroll'], go('thirteenth')),
  tile('5. After payroll', 'Activity Log', 'clock', 'bg-rose-100 text-rose-700', ['admin', 'payroll'], go('company', 'audit')),
  tile('My account', 'My Record', 'card', 'bg-blue-100 text-blue-700', ['employee'], go('me')),
  tile('My account', 'Upload Now', 'upload', 'bg-amber-100 text-amber-700', STAFF, () => { history.back(); sync(); }),
  tile('My account', 'Change Password', 'lock', 'bg-indigo-100 text-indigo-700', [...STAFF, 'employee'], () => {
    open_('profile'); document.querySelector('details.row').open = true; })
];
let section = 'org';
const SECTIONS = { org: 'Company Setup', scripts: 'Email and Files', audit: 'Activity Log' };

function drawer(on) {
  $('drawer').hidden = !on;
  $('menu').setAttribute('aria-current', on);
  if (on) for (const t of Object.keys(TABS)) $('tab-' + t).setAttribute('aria-current', false);
  document.body.classList.toggle('overflow-hidden', on);
}
// Shows one screen; "from menu" screens get a back arrow.
function apply(state) {
  if (!session()) return drawer(false);
  drawer(!!state?.drawer);
  $('back').hidden = !state?.name || !!state.root;
  if (state?.drawer) return;
  section = state?.section || section;
  picked = state?.emp || null;
  view(state?.name || VIEWS[session().role][0]);
  renderPeriod(...attData);
  if (state?.name === 'company') {
    $('script-box').hidden ||= section !== 'scripts';
    $('audit-box').hidden ||= section !== 'audit';
    $('org-box').hidden = section !== 'org';
    $('title').textContent = SECTIONS[section];
  }
}
function open_(name, sec) {
  const state = { name, section: sec };
  history.pushState(state, '');
  apply(state);
}
function buildDrawer() {
  const role = session().role, waiting = $('s-waiting').textContent;
  $('tiles').replaceChildren(...[...new Set(TILES.map(t => t[0]))].flatMap(group => {
    const list = TILES.filter(t => t[0] === group && t[4].includes(role));
    if (!list.length) return [];
    const grid = Object.assign(document.createElement('div'), { className: 'grid grid-cols-3 gap-3' });
    grid.append(...list.map(([, label, icon, color, , run]) => {
      const b = Object.assign(document.createElement('button'), { className: 'tile', type: 'button', onclick: run });
      b.innerHTML = `<span class="${color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[icon]}"/></svg></span>`;
      b.append(label === 'Upload Now' && waiting !== '0' ? `${label} (${waiting})` : label);
      return b;
    }));
    return [Object.assign(document.createElement('h3'), { textContent: group }), grid];
  }));
}
$('menu').onclick = () => {
  if (!$('drawer').hidden) return;
  buildDrawer();
  history.pushState({ drawer: true }, '');
  apply({ drawer: true });
};
$('back').onclick = $('drawer-back').onclick = () => history.back();
addEventListener('popstate', ev => { if (ev.state?.drawer) buildDrawer(); apply(ev.state); });
// Opens one employee's daily records; Back returns to the summary.
function pick(id) {
  const state = { name: 'attendance', emp: id };
  history.pushState(state, '');
  apply(state);
  scrollTo(0, 0);
}
// Bottom tabs and sign-out leave the menu.
for (const id of ['tab-home', 'tab-employees', 'tab-attendance', 'tab-me', 'tab-profile', 'avatar', 'signout'])
  $(id).addEventListener('click', () => {
    drawer(false);
    $('back').hidden = true;
    picked = null;
    renderPeriod(...attData);
    const name = id === 'avatar' ? 'profile' : id.replace('tab-', '');
    history.replaceState(id === 'signout' ? null : { name, root: true }, '');
  });
history.replaceState(null, '');
