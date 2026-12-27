const session = () => JSON.parse(localStorage.getItem('session') || 'null');
const key = () => session()?.token;
const VIEWS = { admin: ['employees', 'attendance', 'users', 'company', 'profile'], hr: ['employees', 'attendance', 'users', 'company', 'profile'],
  payroll: ['employees', 'attendance', 'company', 'profile'], approver: ['employees', 'attendance', 'profile'],
  manager: ['attendance', 'profile'], timekeeper: ['attendance', 'profile'], employee: ['me', 'profile'] };
for (const role of ['admin', 'hr', 'manager', 'timekeeper']) VIEWS[role].push('daily');
for (const role of ['admin', 'payroll', 'approver']) VIEWS[role].push('payruns');
for (const role of ['admin', 'approver']) VIEWS[role].push('approvals');
for (const role of ['admin', 'hr', 'approver', 'manager', 'employee']) VIEWS[role].push('leave');
for (const role of ['admin', 'payroll', 'employee']) VIEWS[role].push('payslips');
for (const role of ['admin', 'hr', 'payroll']) VIEWS[role].push('items');
for (const role of ['admin', 'payroll']) VIEWS[role].push('thirteenth');
for (const role of ['admin', 'payroll']) VIEWS[role].push('reports');
const TABS = { reports: 'Reports', thirteenth: '13th Month', items: 'Loans and Allowances', payslips: 'Payslips', leave: 'Leave', employees: 'Employees', attendance: 'Attendance', users: 'Accounts', me: 'My record', daily: 'Daily Entry', payruns: 'Pay Runs', approvals: 'Approvals', company: 'Company', profile: 'My Profile' };

function view(name) {
  $('title').textContent = TABS[name];
  for (const t of Object.keys(TABS)) {
    $('view-' + t).hidden = t !== name;
    $('tab-' + t).setAttribute('aria-current', t === name);
    $('tab-' + t).hidden = ['users', 'company', 'daily', 'payruns', 'approvals', 'reports', 'thirteenth', 'items', 'payslips', 'leave'].includes(t) || !VIEWS[session()?.role]?.includes(t);
  }
  if (name === 'users') loadUsers();
  if (name === 'payruns') loadRuns();
  if (name === 'reports') loadReports();
  if (name === 'thirteenth') loadThirteenth();
  if (name === 'items') loadItems();
  if (name === 'payslips') loadSlips();
  if (name === 'leave') loadLeave();
  if (name === 'approvals') loadApprovals();
  if (name === 'company') { loadCompany(); loadScripts(); }
  if (name === 'me') renderFiles(session().employee_id, $('my-files'), $('my-photo'));
  const role = session()?.role;
  $('add').hidden = $('edit').querySelector('.primary').hidden = !['admin', 'hr', 'payroll'].includes(role);
  $('period-days').inert = $('days').inert = !['admin', 'hr', 'timekeeper', 'manager'].includes(role);
  if (role !== 'employee') loadLists();
}
function show() {
  const s = session();
  selected = picked = null;
  $('find').value = '';
  touched = adding = editMode = false;
  tab = 'overview';
  shownKey = undefined;
  fill(null);
  $('files-box').hidden = true;
  $('login').hidden = !!s;
  $('app').hidden = $('avatar').hidden = !s;
  if (!s) $('title').textContent = 'Payroll';
  if (s) {
    $('avatar').textContent = $('big-avatar').textContent = s.username.slice(0, 2).toUpperCase();
    $('my-user').textContent = `@${s.username} (${s.role})`;
    document.querySelector('.stats').hidden = ['employee', 'manager', 'timekeeper'].includes(s.role);
  }
  if (s) view(VIEWS[s.role][0]);
}

async function proof(username, password) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 310000,
    salt: enc.encode('payroll:' + username) }, k, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function call(path, body) {
  const res = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + key() } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const dirty = async () => (await Promise.all(STORES.map(s => all(s)))).flat().some(e => e.dirty);
const wipe = async () => { for (const s of STORES) await tx('readwrite', x => x.clear(), s); };

$('login').onsubmit = async ev => {
  ev.preventDefault();
  const username = $('username').value.trim().toLowerCase(), password = $('password').value;
  try {
    const p = await proof(username, password);
    if ($('setup-key').value) {
      if (password.length < 10) throw new Error('Use at least 10 characters');
      await call('setup', { key: $('setup-key').value, username, proof: p, company: $('company-name').value });
    }
    const s = await call('login', { username, proof: p });
    const owner = localStorage.getItem('owner');
    if (owner !== username) {
      // Never show one account's saved data to another, or drop changes that are still waiting.
      if (await dirty() && (owner || s.role === 'employee'))
        throw new Error('This device has changes waiting to upload from another account');
      if (!await dirty()) await wipe();
    }
    localStorage.setItem('owner', username);
    localStorage.setItem('session', JSON.stringify(s));
    localStorage.removeItem('key');
    $('login').reset();
    if (location.hash === '#setup') location.hash = '';
    show();
    sync();
  } catch (err) { formError($('login'), err.message, /character/.test(err.message) ? 'password' : null); }
};
$('signout').onclick = async () => {
  if (await dirty()) return blockError($('signout'), 'Upload waiting changes before signing out');
  await call('logout', {}).catch(() => {});
  await wipe();
  localStorage.removeItem('session');
  localStorage.removeItem('owner');
  localStorage.removeItem('org');
  show();
};

async function loadUsers() {
  const select = $('user').elements.employee_id;
  select.replaceChildren(new Option('none', ''), ...(await all('employees')).map(e => new Option(e.name, e.id)));
  const admin = session().role === 'admin';
  $('user').elements.role.replaceChildren(...(admin ? ['employee', 'hr', 'payroll', 'approver', 'manager', 'timekeeper', 'admin'] : ['employee']).map(r => new Option(r)));
  try {
    $('accounts').replaceChildren(...(await call('users')).map(u => {
      const b = document.createElement('button');
      b.textContent = `${u.username} (${u.role}${u.active ? '' : ', disabled'})`;
      b.onclick = () => {
        const f = $('user').elements;
        f.username.value = u.username; f.role.value = u.role;
        f.employee_id.value = u.employee_id ?? ''; f.active.checked = !!u.active;
      };
      const li = document.createElement('li'); li.append(b); return li;
    }));
  } catch { $('accounts').textContent = 'Connect to the internet to manage accounts.'; }
}
$('user').onsubmit = async ev => {
  ev.preventDefault();
  const f = $('user').elements, username = f.username.value.trim().toLowerCase();
  try {
    await call('users', { username, role: f.role.value, employee_id: f.employee_id.value,
      active: f.active.checked, proof: await proof(username, f.password.value) });
    $('user').reset();
    await loadUsers();
    toast('Account saved');
  } catch (err) { formError($('user'), err.message, /taken/.test(err.message) ? 'username' : null); }
};

function renderMe(employees, records) {
  const me = employees.find(e => e.id === session()?.employee_id);
  $('my-name').textContent = me?.name ?? session()?.username ?? '';
  $('s-employees').textContent = employees.length;
  $('s-active').textContent = employees.filter(e => e.active).length;
  $('s-waiting').textContent = [...employees, ...records].filter(e => e.dirty).length;
  const rows = me ? [['Name', me.name], ['Employee no.', me.employee_no],
    ...Object.entries(JSON.parse(me.profile || '{}')).map(([k, v]) => [LABELS[k] ?? k.replaceAll('_', ' '), v === true ? 'on file' : v])] : [];
  $('me').replaceChildren(...rows.flatMap(([k, v]) => [
    Object.assign(document.createElement('dt'), { textContent: k }),
    Object.assign(document.createElement('dd'), { textContent: v })]));
  $('my-days').replaceChildren(...records.filter(r => r.employee_id === me?.id)
    .sort((a, b) => b.work_date.localeCompare(a.work_date)).map(r => Object.assign(document.createElement('li'),
      { textContent: `${r.work_date}: ${r.status}, late ${r.late_minutes} min, overtime ${r.ot_minutes} min` })));
}

for (const t of Object.keys(TABS)) $('tab-' + t).onclick = () => view(t);
$('avatar').onclick = () => view('profile');
$('password-form').onsubmit = async ev => {
  ev.preventDefault();
  const f = ev.target.elements, { username } = session();
  try {
    await call('password', { proof: await proof(username, f.current.value), next: await proof(username, f.next.value) });
    ev.target.reset();
    toast('Password changed');
  } catch (err) { formError(ev.target, err.message, /Current/.test(err.message) ? 'current' : null); }
};
addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault();
  $('install').hidden = false;
  $('install').onclick = () => { ev.prompt(); $('install').hidden = true; };
});
$('ios-hint').hidden = !/iphone|ipad/i.test(navigator.userAgent) || navigator.standalone;

// The access key field appears only at the address ending in #setup (first admin or recovery).
const setupMode = () => { $('setup-row').hidden = location.hash !== '#setup'; $('setup-key').value = ''; };
addEventListener('hashchange', setupMode);
setupMode();

const item = text => Object.assign(document.createElement('li'), { textContent: text });
async function loadLists() {
  try {
    const org = await call('org');
    localStorage.setItem('org', JSON.stringify(org));
    for (const type of ['department', 'cost_center', 'pay_group', 'shift'])
      $('list-' + type).replaceChildren(...org.filter(o => o.type === type).map(o => new Option(o.name)));
  } catch { /* offline: the fields still accept typing */ }
}
async function loadCompany() {
  const canSeeLog = ['admin', 'payroll'].includes(session().role);
  $('audit-box').hidden = !canSeeLog;
  try {
    $('org-list').replaceChildren(...(await call('org')).map(o => {
      const li = item(`${o.type.replace('_', ' ')}: ${o.name} ${o.details} `);
      if (['admin', 'hr', 'payroll'].includes(session().role)) {
        const b = el('button', 'Delete');
        b.onclick = async () => {
          if (!confirm(`Delete ${o.name}?`)) return;
          try { await call('org', { remove: o.id }); await loadCompany(); await loadLists(); toast('Deleted'); } catch (err) { blockError(b, err.message); }
        };
        li.append(b);
      }
      return li;
    }));
    if (!canSeeLog) return;
    const names = Object.fromEntries((await all('employees')).map(e => [e.id, e.name]));
    $('audit').replaceChildren(...(await call('audit')).map(a => item(
      `${new Date(a.at).toLocaleString('en-PH')} · ${a.username} · ${a.action} ${names[a.record_id] ?? a.record_id} · ${a.detail}`)));
  } catch { $('org-list').replaceChildren(item('Connect to the internet to view company settings.')); }
}
$('org').onsubmit = async ev => {
  ev.preventDefault();
  try {
    await call('org', Object.fromEntries(new FormData(ev.target)));
    ev.target.reset();
    await loadCompany();
    toast('Company setting saved');
  } catch (err) { formError($('org'), err.message, /cut-off/.test(err.message) ? 'custom' : null); }
};

// Show only the fields of the chosen setup type.
const orgFields = () => {
  const type = $('org').elements.type.value;
  for (const label of $('org').querySelectorAll('[data-for]')) label.hidden = !label.dataset.for.split(' ').includes(type);
  $('org').elements.namedItem('name').required = type !== 'holiday';
};
$('org').elements.type.addEventListener('change', orgFields);
$('org').addEventListener('reset', () => setTimeout(orgFields));
orgFields();
