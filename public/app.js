const $ = id => document.getElementById(id);
const form = $('edit');
const STORES = ['employees', 'attendance'];
let db, editing = null, syncing = false, again = false, reloadWaiting = false;
const PROFILE = {
  'Personal': { birth_date: 'date', sex: ['female', 'male'], civil_status: ['single', 'married', 'widowed', 'separated'],
    mobile: 'tel', email: 'email', address: 'text' },
  'Employment': { date_hired: 'date', position: 'text', department: 'text',
    cost_center: 'text', pay_group: 'text',
    employment_status: ['probationary', 'regular', 'project', 'fixed-term', 'separated'], date_separated: 'date' },
  'Bank': { bank_name: 'text', account_name: 'text', account_no: 'text' },
  'Government numbers': { sss_no: 'text', philhealth_no: 'text', pagibig_no: 'text', tin: 'text' },
  'Emergency contact': { emergency_name: 'text', emergency_relationship: 'text', emergency_phone: 'tel' },
  'Documents on file': { resume: 'checkbox', contract: 'checkbox', birth_certificate: 'checkbox',
    nbi_clearance: 'checkbox', medical_result: 'checkbox', diploma_or_records: 'checkbox', remarks: 'text' }
};
const LABELS = { sss_no: 'SSS no.', philhealth_no: 'PhilHealth no.', pagibig_no: 'Pag-IBIG no.', tin: 'TIN', nbi_clearance: 'NBI clearance' };
const profileInputs = {};
for (const [title, fields] of Object.entries(PROFILE)) {
  const box = document.createElement('details');
  box.append(Object.assign(document.createElement('summary'), { textContent: title }));
  for (const [k, type] of Object.entries(fields)) {
    const el = document.createElement(Array.isArray(type) ? 'select' : 'input');
    if (Array.isArray(type)) el.append(new Option('not set', ''), ...type.map(v => new Option(v)));
    else el.type = type;
    if (['department', 'cost_center', 'pay_group'].includes(k)) {
      el.setAttribute('list', 'list-' + k);
      box.append(Object.assign(document.createElement('datalist'), { id: 'list-' + k }));
    }
    const label = document.createElement('label');
    const text = LABELS[k] ?? k[0].toUpperCase() + k.slice(1).replaceAll('_', ' ');
    if (type === 'checkbox') { label.className = 'check'; label.append(el, text); }
    else label.append(text, el);
    box.append(label);
    profileInputs[k] = el;
  }
  $('profile').append(box);
}
const readProfile = () => JSON.stringify(Object.fromEntries(Object.entries(profileInputs)
  .map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value.trim()]).filter(([, v]) => v)));
function fillProfile(json) {
  const data = JSON.parse(json || '{}');
  for (const [k, el] of Object.entries(profileInputs))
    if (el.type === 'checkbox') el.checked = !!data[k]; else el.value = data[k] ?? '';
}

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('payroll', 2);
  r.onupgradeneeded = () => {
    for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const tx = (mode, fn, store = 'employees') => new Promise((ok, no) => {
  const t = db.transaction(store, mode);
  const r = fn(t.objectStore(store));
  t.oncomplete = () => ok(r && r.result);
  t.onerror = t.onabort = () => no(t.error);
});
const all = store => tx('readonly', s => s.getAll(), store);
const get = (id, store) => tx('readonly', s => s.get(id), store);
const put = (e, store) => tx('readwrite', s => s.put(e), store);

const api = (store, method, body) => fetch('/api/' + store, {
  method, body: body && JSON.stringify(body),
  headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' }
});

async function render(message) {
  const list = (await all()).sort((a, b) => a.name.localeCompare(b.name));
  renderPeople(list);
  const records = await all('attendance');
  renderAttendance(list, records);
  renderMe(list, records);
  const waiting = [...list, ...records].filter(e => e.dirty).length;
  $('status').textContent = message ||
    (navigator.onLine ? 'Online' : 'Offline') + (waiting ? `, ${waiting} waiting to upload` : '');
}

const keepOrTake = (rec, store) => [['Keep mine', true], ['Use server', false]].map(([label, mine]) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = async () => {
    await put(mine ? { ...rec, base_rev: rec.conflict.rev, conflict: null }
                   : { ...rec.conflict, base_rev: rec.conflict.rev }, store);
    document.activeElement.blur();
    sync();
  };
  return b;
});

// One editable day for one employee.
function dayRow(e, date, records, label, heading) {
  const id = `${e.id}_${date}`, rec = records.find(r => r.id === id);
  const tr = document.createElement('tr');
  Object.assign(tr.insertCell(), { textContent: label }).dataset.label = heading;
  const status = document.createElement('select');
  status.append(new Option('—', ''), ...['present', 'absent', 'leave', 'restday'].map(v => new Option(v)));
  status.value = rec?.status ?? '';
  const number = k => Object.assign(document.createElement('input'),
    { type: 'number', min: 0, max: 1440, step: 1, value: rec?.[k] ?? 0 });
  const fields = { status, late_minutes: number('late_minutes'), ot_minutes: number('ot_minutes') };
  for (const [k, el] of Object.entries(fields)) {
    el.setAttribute('aria-label', `${k.replace('_', ' ')} for ${e.name}`);
    el.onchange = async () => {
      const value = k === 'status' ? el.value : Math.min(1440, Math.max(0, Math.round(Number(el.value) || 0)));
      const old = await get(id, 'attendance');
      if (k === 'status' && !value) { el.value = old?.status ?? ''; return; }
      el.value = value;
      if (!old && k !== 'status') status.value = 'present';
      await put({ late_minutes: 0, ot_minutes: 0, base_rev: 0, ...old, id, employee_id: e.id,
        work_date: date, status: status.value, [k]: value, error: null,
        dirty: true, stamp: crypto.randomUUID() }, 'attendance');
      sync();
    };
    const td = tr.insertCell();
    td.dataset.label = { status: 'Status', late_minutes: 'Late (min)', ot_minutes: 'Overtime (min)' }[k];
    td.append(el);
  }
  const note = tr.insertCell();
  note.textContent = rec?.conflict ? `Conflict (server: ${rec.conflict.status}, late ${rec.conflict.late_minutes}, OT ${rec.conflict.ot_minutes}) `
    : rec?.error || (rec?.dirty ? 'Waiting to upload' : '');
  if (rec?.conflict) note.append(...keepOrTake(rec, 'attendance'));
  return tr;
}

let picked = null, attData = [[], []], anchor = null;
const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const shift = (day, n) => iso(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8) + n);
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const nice = (day, opts) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', ...opts });
function period() {
  const scheme = $('scheme').value, day = anchor ?? localToday();
  if (scheme === 'custom') return [$('from').value, $('to').value];
  if (scheme === 'week') {
    const from = shift(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
    return [from, shift(from, 6)];
  }
  const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1;
  const starts = [-1, 0, 1].flatMap(o => scheme.split(',').map(d => iso(y, m + o, +d)));
  const i = starts.findLastIndex(x => x <= day);
  return [starts[i], shift(starts[i + 1], -1)];
}
function totals(rows) {
  const count = status => rows.filter(r => r.status === status).length;
  const sum = k => rows.reduce((n, r) => n + r[k], 0);
  return [['Present', count('present')], ['Absent', count('absent')], ['Leave', count('leave')], ['Rest day', count('restday')],
    ['Late days', rows.filter(r => r.late_minutes > 0).length], ['Late min', sum('late_minutes')], ['OT hours', +(sum('ot_minutes') / 60).toFixed(2)]];
}
const chips = rows => totals(rows).map(([k, v]) => {
  const c = el('span', '', 'chip'); c.append(el('b', String(v)), k); return c;
});

function renderPeriod(employees, records) {
  const [from, to] = period(), valid = from && to && from <= to;
  const rows = valid ? records.filter(r => r.work_date >= from && r.work_date <= to) : [];
  $('period-label').textContent = valid ? `${nice(from)} – ${nice(to, { year: 'numeric' })}` : 'Choose dates';
  $('period-note').hidden = !(valid && from < shift(localToday(), -62));
  $('period-note').textContent = 'Only the last 62 days are kept on this device, so this period may be incomplete.';
  const e = employees.find(x => x.id === picked);
  $('summary').hidden = !!e;
  $('att-detail').hidden = !e;
  if (!e) {
    const list = employees.filter(x => x.active || rows.some(r => r.employee_id === x.id));
    const line = (tag, cells) => {
      const row = el(tag, '', 'line');
      row.append(...cells.map(c => el('span', String(c))));
      return row;
    };
    const head = el('li', ''); head.append(line('div', ['Employee', 'Pres', 'Abs', 'Leave', 'Late', 'OT h']));
    $('summary').replaceChildren(head, ...list.map(x => {
      const mine = rows.filter(r => r.employee_id === x.id), t = Object.fromEntries(totals(mine));
      const flag = mine.some(r => r.conflict || r.error) ? ' ⚠' : mine.some(r => r.dirty) ? ' ↑' : '';
      const b = line('button', [x.name + flag, t.Present, t.Absent, t.Leave,
        t['Late min'] ? `${t['Late days']} (${t['Late min']}m)` : 0, t['OT hours']]);
      b.onclick = () => pick(x.id);
      const li = el('li', ''); li.append(b); return li;
    }));
    if (!list.length) $('summary').append(el('li', 'No employees yet.', 'empty'));
    return;
  }
  $('att-name').textContent = `${e.name} · ${e.employee_no}`;
  $('att-total').replaceChildren(...chips(rows.filter(r => r.employee_id === e.id)));
  const body = $('period-days'), shown = `${e.id} ${from} ${to}`;
  if (body.contains(document.activeElement) && body.dataset.shown === shown) return;
  body.dataset.shown = shown;
  const days = [];
  for (let d = from; valid && d <= to && days.length < 62; d = shift(d, 1)) days.push(d);
  body.replaceChildren(...days.map(d => dayRow(e, d, records, nice(d, { weekday: 'short' }), 'Date')));
}

function renderAttendance(employees, records) {
  attData = [employees, records];
  renderPeriod(employees, records);
  const body = $('days'), date = $('date').value;
  // Do not rebuild the sheet while someone is typing in it.
  if (body.contains(document.activeElement) && body.dataset.date === date) return;
  body.dataset.date = date;
  body.replaceChildren(...employees.filter(e => e.active).map(e => dayRow(e, date, records, e.name, 'Name')));
}

async function syncStore(store) {
  for (const e of (await all(store)).filter(x => x.dirty && !x.conflict)) {
    const res = await api(store, 'PUT', e);
    if (res.status === 401) throw new Error('Please sign in again');
    if (res.status >= 500) throw new Error('Server error, will retry');
    const data = await res.json();
    const now = await get(e.id, store);
    const changed = now.stamp !== e.stamp; // edited while uploading
    if (res.ok) await put(changed ? { ...now, base_rev: data.rev } : { ...data, base_rev: data.rev }, store);
    else if (res.status === 409) await put({ ...now, conflict: data.server }, store);
    else await put({ ...now, error: data.error }, store);
  }
  const res = await api(store, 'GET');
  if (res.status === 401) throw new Error('Please sign in again');
  if (!res.ok) throw new Error('Server error, will retry');
  for (const r of await res.json()) {
    const local = await get(r.id, store);
    if (!local?.dirty) await put({ ...r, base_rev: r.rev }, store);
  }
}

async function sync() {
  if (syncing) again = true;
  if (syncing || !key() || !navigator.onLine) return render();
  syncing = true;
  let message;
  try {
    for (const store of STORES) await syncStore(store);
  } catch (err) {
    message = err.message;
    if (message === 'Please sign in again') { localStorage.removeItem('session'); show(); }
  }
  syncing = false;
  await render(message);
  if (again) { again = false; if (!message) sync(); }
}

let selected = null, people = [];
const peso = c => (c / 100).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' });
const statusOf = e => e.conflict ? 'Conflict' : e.error || (e.dirty ? 'Waiting to upload' : e.active ? 'Active' : 'Inactive');
const el = (tag, textContent, className = '') => Object.assign(document.createElement(tag), { textContent, className });
const canEdit = () => ['admin', 'hr', 'payroll'].includes(session()?.role);

function renderPeople(list) {
  people = list;
  showMatches();
  const e = list.find(x => x.id === selected);
  $('person').hidden = !e;
  $('pick').hidden = !!e;
  $('pick').textContent = list.length ? 'Type a name or employee number to view a record.' : 'No employees yet.';
  const conflicts = list.filter(x => x.conflict).length;
  if (!e && conflicts) $('pick').textContent += ` ${conflicts} record(s) need review: search "conflict".`;
  if (!e) return;
  const data = JSON.parse(e.profile || '{}');
  const card = (title, rows) => {
    const box = el('div', '', 'card'), dl = el('dl', '');
    for (const [k, v] of rows) dl.append(el('dt', k), el('dd', v));
    box.append(el('h3', title), dl);
    return box;
  };
  const head = el('div', '', 'person-head');
  head.append(el('h2', e.name), el('p', `${e.employee_no} · ${statusOf(e)}`));
  const parts = [head];
  if (e.conflict) {
    const box = el('div', `The server has a different version: ${e.conflict.name}, ${peso(e.conflict.rate_centavos)}. `, 'card');
    box.append(...keepOrTake(e, 'employees'));
    parts.push(box);
  }
  if (canEdit()) {
    const b = el('button', 'Edit record', 'primary w-full');
    b.onclick = () => edit(e);
    parts.push(b);
  }
  parts.push(card('Pay', [['Pay type', e.pay_type], ['Rate', peso(e.rate_centavos)]]));
  for (const [title, fields] of Object.entries(PROFILE)) {
    const rows = Object.keys(fields).filter(k => data[k])
      .map(k => [LABELS[k] ?? k[0].toUpperCase() + k.slice(1).replaceAll('_', ' '), data[k] === true ? 'On file' : data[k]]);
    if (rows.length) parts.push(card(title, rows));
  }
  $('person-info').replaceChildren(...parts);
}

const found = () => {
  const words = $('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return people.filter(e => words.every(w => `${e.employee_no} ${e.name} ${e.conflict ? 'conflict' : ''}`.toLowerCase().includes(w)));
};
function showMatches() {
  const list = found(), typed = !!$('find').value.trim();
  $('matches').hidden = !typed;
  $('matches').replaceChildren(...list.slice(0, 8).map(e => {
    const b = el('button', `${e.employee_no} · ${e.name}${statusOf(e) === 'Active' ? '' : ` (${statusOf(e)})`}`);
    b.type = 'button';
    b.onclick = () => choose(e.id);
    const li = el('li', ''); li.append(b); return li;
  }));
  if (typed && !list.length) $('matches').append(el('li', 'No match'));
  if (list.length > 8) $('matches').append(el('li', `${list.length - 8} more. Keep typing.`));
}
const loadPerson = () => renderFiles(selected && canEdit() ? selected : null, $('person-files'), $('person-photo'));
function choose(id) {
  selected = id;
  $('find').value = '';
  $('find').blur();
  renderPeople(people);
  loadPerson();
}
$('find').oninput = showMatches;
$('find').onkeydown = ev => { if (ev.key === 'Enter' && found()[0]) choose(found()[0].id); };

function edit(e) {
  editing = e.id;
  for (const k of ['employee_no', 'name', 'pay_type']) form[k].value = e[k];
  form.rate.value = e.rate_centavos / 100;
  form.active.checked = !!e.active;
  fillProfile(e.profile);
  $('dialog').showModal();
  loadFiles(e.id);
}

form.onsubmit = async ev => {
  ev.preventDefault();
  const old = editing && await get(editing);
  await put({
    id: (selected = editing || crypto.randomUUID()),
    employee_no: form.employee_no.value.trim(), name: form.elements.name.value.trim(),
    pay_type: form.pay_type.value, rate_centavos: Math.round(Number(form.rate.value) * 100),
    active: form.active.checked ? 1 : 0, profile: readProfile(),
    base_rev: old?.base_rev ?? 0, conflict: old?.conflict ?? null,
    dirty: true, stamp: crypto.randomUUID()
  });
  $('dialog').close();
  sync();
};
form.onreset = () => {
  editing = null;
  if (reloadWaiting) setTimeout(() => location.reload());
};
$('add').onclick = () => { form.reset(); loadFiles(null); $('dialog').showModal(); };
$('cancel').onclick = () => $('dialog').close();
$('dialog').onclose = () => { form.reset(); loadPerson(); };
const today = new Date();
$('date').value = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
$('date').onchange = () => render();
$('scheme').value = localStorage.getItem('scheme') || '1,16';
const redraw = () => {
  $('custom').hidden = $('scheme').value !== 'custom';
  $('stepper').hidden = !$('custom').hidden;
  renderPeriod(...attData);
};
$('scheme').onchange = () => { localStorage.setItem('scheme', $('scheme').value); anchor = null; redraw(); };
$('from').onchange = $('to').onchange = redraw;
$('prev').onclick = () => { anchor = shift(period()[0], -1); redraw(); };
$('next').onclick = () => { anchor = shift(period()[1], 1); redraw(); };
$('custom').hidden = $('scheme').value !== 'custom';
$('stepper').hidden = !$('custom').hidden;

(async () => {
  db = await open();
  db.onversionchange = () => { db.close(); location.reload(); };
  $('version').textContent = 'Version ' + APP_VERSION;
  show();
  sync();
  addEventListener('online', sync);
  addEventListener('offline', () => render());
  if (!('serviceWorker' in navigator)) return;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker) return;
    const typing = form.employee_no.value || form.elements.name.value || form.rate.value || readProfile() !== '{}';
    if (typing) reloadWaiting = true; else location.reload();
  });
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const check = () => { if (navigator.onLine) { reg.update().catch(() => {}); sync(); } };
  addEventListener('online', check);
  setInterval(check, 600000); // every 10 minutes, to stay within D1's free daily reads
})();
