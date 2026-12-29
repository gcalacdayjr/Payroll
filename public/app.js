const $ = id => document.getElementById(id);
const form = $('edit');
const STORES = ['employees', 'attendance'];
let db, editing = null, syncing = false, again = false, reloadWaiting = false;
// Company setup is kept on the device so shifts and holidays work offline.
const orgList = () => JSON.parse(localStorage.getItem('org') || '[]');
const PROFILE = {
  'Personal': { birth_date: 'date', sex: ['female', 'male'], civil_status: ['single', 'married', 'widowed', 'separated'],
    mobile: 'tel', email: 'email', address: 'text' },
  'Employment': { date_hired: 'date', position: 'text', department: 'text',
    cost_center: 'text', pay_group: 'text', shift: 'text',
    work_days_per_year: ['313', '261', '365'], minimum_wage_earner: 'checkbox',
    rest_day: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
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
  box.className = 'section';
  box.dataset.tab = ['Personal', 'Government numbers', 'Emergency contact'].includes(title) ? 'personal' : 'employment';
  box.append(Object.assign(document.createElement('summary'), { textContent: title }));
  for (const [k, type] of Object.entries(fields)) {
    // Company setup lists are dropdowns, not type-in boxes, so the saved name always matches.
    const listed = ['department', 'cost_center', 'pay_group', 'shift'].includes(k);
    const el = document.createElement(Array.isArray(type) || listed ? 'select' : 'input');
    if (Array.isArray(type)) el.append(new Option('not set', ''), ...type.map(v => new Option(v)));
    else if (!listed) el.type = type;
    el.dataset.list = listed ? k : '';
    const label = document.createElement('label');
    const text = LABELS[k] ?? k[0].toUpperCase() + k.slice(1).replaceAll('_', ' ');
    if (type === 'checkbox') { label.className = 'check'; label.append(el, text); }
    else label.append(text, el);
    box.append(label);
    el.name = k;
    profileInputs[k] = el;
  }
  $('profile').append(box);
}
fillLists();
const readProfile = () => JSON.stringify(Object.fromEntries(Object.entries(profileInputs)
  .map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value.trim()]).filter(([, v]) => v)));
// Keeps a stored value selectable even if it is no longer in Company Setup.
function choice(el, value) {
  if (el.tagName === 'SELECT' && value && ![...el.options].some(o => o.value === value)) el.add(new Option(value));
  el.value = value;
}
function fillLists() {
  for (const el of Object.values(profileInputs).filter(x => x.dataset.list)) {
    const value = el.value;
    el.replaceChildren(new Option('not set', ''), ...orgList().filter(o => o.type === el.dataset.list).map(o => new Option(o.name)));
    choice(el, value);
  }
}
function fillProfile(json) {
  const data = JSON.parse(json || '{}');
  for (const [k, el] of Object.entries(profileInputs))
    if (el.type === 'checkbox') el.checked = !!data[k]; else choice(el, data[k] ?? '');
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
  if (message) toast(message);
  $('status').textContent =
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
  const first = Object.assign(tr.insertCell(), { textContent: label });
  first.dataset.label = heading;
  const holiday = orgList().find(o => o.type === 'holiday' && o.name === date)?.details ?? HOLIDAYS[date];
  const profile = JSON.parse(e.profile || '{}');
  const dayName = new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
  // Monthly-paid staff work Monday to Friday.
  const restDay = e.pay_type === 'monthly' ? ['saturday', 'sunday'].includes(dayName) : profile.rest_day === dayName;
  for (const text of [holiday, restDay && 'Rest day']) if (text) first.append(el('small', text, 'day-note'));
  const status = document.createElement('select');
  status.append(new Option('—', ''), ...['present', 'absent', 'leave', 'restday'].map(v => new Option(v)));
  status.value = rec?.status ?? '';
  const number = k => Object.assign(document.createElement('input'),
    { type: 'number', min: 0, max: 1440, step: 1, value: rec?.[k] ?? 0 });
  const clock = k => Object.assign(document.createElement('input'), { type: 'time', value: rec?.[k] ?? '' });
  const fields = { status, time_in: clock('time_in'), time_out: clock('time_out'),
    late_minutes: number('late_minutes'), ot_minutes: number('ot_minutes') };
  for (const [k, el] of Object.entries(fields)) {
    el.setAttribute('aria-label', `${k.replace('_', ' ')} for ${e.name}`);
    el.onchange = async () => {
      const value = k === 'status' || k.startsWith('time_') ? el.value : Math.min(1440, Math.max(0, Math.round(Number(el.value) || 0)));
      const old = await get(id, 'attendance');
      if (k === 'status' && !value) { el.value = old?.status ?? ''; return; }
      el.value = value;
      if (!old && k !== 'status') status.value = 'present';
      const next = { late_minutes: 0, ot_minutes: 0, base_rev: 0, ...old, id, employee_id: e.id,
        work_date: date, status: status.value || 'present', [k]: value, error: null,
        review: '', dirty: true, stamp: crypto.randomUUID() };
      // Times fill in late, undertime, overtime and night minutes from the employee's shift.
      if (k.startsWith('time_')) {
        const found = orgList().find(o => o.type === 'shift' && o.name === profile.shift)?.details.match(/^(.{5})-(.{5}) (\d+)$/);
        const shift = found && { start: found[1], end: found[2], rest: +found[3] };
        const result = computeTimes(next.time_in, next.time_out, shift, restDay || next.status === 'restday');
        // Without a shift, typed late and overtime values are kept.
        Object.assign(next, shift || restDay ? result : { night_minutes: result.night_minutes });
        fields.late_minutes.value = next.late_minutes;
        fields.ot_minutes.value = next.ot_minutes;
        if (value && next.status !== 'restday') status.value = next.status = 'present';
      }
      await put(next, 'attendance');
      savedToast(`Attendance saved for ${e.name}`, 'attendance', old, next);
      sync();
    };
    const td = tr.insertCell();
    td.dataset.label = { status: 'Status', time_in: 'Time in', time_out: 'Time out', late_minutes: 'Late (min)', ot_minutes: 'Overtime (min)' }[k];
    td.append(el);
  }
  const note = tr.insertCell();
  note.textContent = rec?.conflict ? `Conflict (server: ${rec.conflict.status}, late ${rec.conflict.late_minutes}, OT ${rec.conflict.ot_minutes}) `
    : rec?.error || (rec?.dirty ? 'Waiting to upload' : '');
  const extra = [rec?.review && { pending: 'Pending approval', approved: 'Approved', rejected: 'Rejected' }[rec.review],
    rec?.undertime_minutes && `Undertime ${rec.undertime_minutes}m`, rec?.night_minutes && `Night ${rec.night_minutes}m`].filter(Boolean);
  if (extra.length) note.prepend(el('small', extra.join(' · '), 'day-note'));
  if (rec?.conflict) note.append(...keepOrTake(rec, 'attendance'));
  return tr;
}

let picked = null, attData = [[], []], anchor = null;
const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const shift = (day, n) => iso(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8) + n);
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const nice = (day, opts) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', ...opts });
function period() {
  const scheme = $('scheme').value;
  return scheme === 'custom' ? [$('from').value, $('to').value] : periodOf(scheme, anchor ?? localToday());
}
// Scheme: 'day', 'week', or the start day(s) of the month such as '1,16'.
function periodOf(scheme, day) {
  if (scheme === 'day') return [day, day];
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
  const sum = k => rows.reduce((n, r) => n + (r[k] || 0), 0);
  return [['Present', count('present')], ['Absent', count('absent')], ['Leave', count('leave')], ['Rest day', count('restday')],
    ['Late days', rows.filter(r => r.late_minutes > 0).length], ['Late min', sum('late_minutes')], ['OT hours', +(sum('ot_minutes') / 60).toFixed(2)],
    ['Undertime min', sum('undertime_minutes')], ['Night hours', +(sum('night_minutes') / 60).toFixed(2)]];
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
  renderProfile();
  renderPeriod(employees, records);
  const body = $('days'), date = $('date').value;
  // Do not rebuild the sheet while someone is typing in it.
  if (body.contains(document.activeElement) && body.dataset.date === date) return;
  body.dataset.date = date;
  body.replaceChildren(...employees.filter(e => e.active).map(e => dayRow(e, date, records, e.name, 'Name')));
}

let notice = '';
async function syncStore(store) {
  for (const e of (await all(store)).filter(x => x.dirty && !x.conflict)) {
    const res = await api(store, 'PUT', e);
    if (res.status === 401) throw new Error('Please sign in again');
    if (res.status >= 500) throw new Error('Server error, will retry');
    const data = await res.json();
    if (res.status === 423) { // already paid: drop the local change
      if (data.server) await put({ ...data.server, base_rev: data.server.rev }, store);
      else await tx('readwrite', x => x.delete(e.id), store);
      notice = data.error;
      continue;
    }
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
  await render(message || notice);
  notice = '';
  if (again) { again = false; if (!message) sync(); }
}

let selected = null, people = [];
const peso = c => (c / 100).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' });
const statusOf = e => e.conflict ? 'Conflict' : e.error || (e.dirty ? 'Waiting to upload' : e.active ? 'Active' : 'Inactive');
const el = (tag, textContent, className = '') => Object.assign(document.createElement(tag), { textContent, className });
const canEdit = () => ['admin', 'hr', 'payroll'].includes(session()?.role);

// The form is always on screen as a blank outline, and fills when an employee is chosen.
let touched = false, adding = false, shownKey, shownRev = 0;
function fill(e, blank) {
  const f = form.elements;
  editing = e?.id ?? null;
  f.employee_no.value = e?.employee_no ?? '';
  f.namedItem('name').value = e?.name ?? '';
  f.pay_type.value = e?.pay_type ?? (blank ? 'monthly' : '');
  f.rate.value = e ? e.rate_centavos / 100 : '';
  f.active.checked = e ? !!e.active : !!blank;
  fillProfile(e?.profile);
}
function renderPeople(list) {
  people = list;
  showMatches();
  const e = list.find(x => x.id === selected);
  if (!touched && !adding) {
    const key = e ? JSON.stringify([e.id, e.employee_no, e.name, e.pay_type, e.rate_centavos, e.active, e.profile]) : '';
    if (key !== shownKey) { shownKey = key; fill(e); }
    shownRev = e?.base_rev ?? 0;
  }
  const info = e ? JSON.parse(e.profile || '{}') : {};
  const name = e?.name ?? (adding ? 'New employee' : 'No employee selected');
  const conflicts = list.filter(x => x.conflict).length;
  $('pick').textContent = e?.error ? e.error : conflicts && !e ? `${conflicts} record(s) need review: search "conflict".`
    : list.length ? '' : 'No employees yet.';
  $('conflict').hidden = !e?.conflict;
  if (e?.conflict) $('conflict').replaceChildren(
    `The server has a different version: ${e.conflict.name}, ${peso(e.conflict.rate_centavos)}. `, ...keepOrTake(e, 'employees'));
  $('fields').disabled = !(adding || e) || !canEdit();
  renderProfile();
}

// Read view: a header, tabs and cards. The pencil swaps the current tab's cards for its form fields.
let tab = 'overview', editMode = false;
const PATHS = { id: 'M3 5h18v14H3zM7 10h4M7 14h10', mail: 'M3 6h18v12H3zM3 7l9 7 9-7', phone: 'M5 4h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  date: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4', pin: 'M12 21s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12ZM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  dot: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', pen: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4' };
function icon(name) {
  const box = el('span', '', 'ico');
  box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  return box;
}
function infoCard(title, rows, action) {
  const card = el('div', '', 'card'), head = el('div', '', 'card-head');
  head.append(el('h3', title));
  if (action) head.append(action);
  card.append(head);
  for (const [name, label, value] of rows) {
    const row = el('div', '', 'info');
    row.append(icon(name), el('span', label), el('b', value || '—'));
    card.append(row);
  }
  return card;
}
const titleCase = s => s ? s[0].toUpperCase() + s.slice(1).replaceAll('_', ' ') : '';
const friendly = day => day ? nice(day, { year: 'numeric' }) : '';
function renderProfile() {
  const e = people.find(x => x.id === selected), d = JSON.parse(e?.profile || '{}');
  const name = e?.name ?? (adding ? 'New employee' : 'No employee selected');
  $('initials').textContent = e ? name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() : '?';
  $('hero-name').textContent = name;
  $('hero-sub').textContent = e ? d.position || 'No position set' : 'Search above to open a profile';
  $('hero-status').hidden = $('dot').hidden = !e;
  $('hero-status').textContent = e ? statusOf(e) : '';
  $('hero-status').dataset.s = $('dot').dataset.s = e ? statusOf(e) : '';
  $('hero-team').textContent = [d.department, titleCase(d.employment_status)].filter(Boolean).join(' • ');
  for (const b of $('tabs').children) b.setAttribute('aria-selected', b.dataset.tab === tab);

  const editable = editMode && canEdit() && (adding || !!e);
  $('edit').hidden = !editable;
  $('actions').hidden = !editable;
  $('cards').hidden = editable;
  for (const box of $('fields').querySelectorAll('[data-tab]')) {
    box.hidden = box.dataset.tab !== tab;
    if (!box.hidden && editable) box.open = true;
  }
  if (editable) return;

  const pen = () => {
    if (!e || !canEdit()) return null;
    const b = el('button', '', 'pen');
    b.type = 'button';
    b.setAttribute('aria-label', 'Edit');
    b.append(icon('pen'));
    b.onclick = () => { editMode = true; if (tab === 'overview' || tab === 'activity') tab = 'employment'; renderProfile(); };
    return b;
  };
  const section = title => infoCard(title, Object.entries(PROFILE[title]).map(([k, type]) => [type === 'date' ? 'date' : 'dot',
    LABELS[k] ?? titleCase(k), type === 'date' ? friendly(d[k]) : d[k] === true ? 'On file' : d[k]]), pen());
  const mine = attData[1].filter(r => r.employee_id === e?.id).sort((a, b) => b.work_date.localeCompare(a.work_date));
  const activity = rows => infoCard('Recent activity', rows.length ? rows.map(r => ['date', friendly(r.work_date),
    `${titleCase(r.status)}${r.late_minutes ? ` · late ${r.late_minutes}m` : ''}${r.ot_minutes ? ` · OT ${r.ot_minutes}m` : ''}`]) : [['date', 'Attendance', 'No records yet']]);
  let cards;
  if (tab === 'personal') cards = ['Personal', 'Government numbers', 'Emergency contact'].map(section);
  else if (tab === 'employment') cards = [infoCard('Pay', [['id', 'Pay type', titleCase(e?.pay_type)], ['id', 'Rate', e ? peso(e.rate_centavos) : '']], pen()),
    ...['Employment', 'Bank', 'Documents on file'].map(section)];
  else if (tab === 'activity') cards = [activity(mine.slice(0, 30))];
  else {
    const [from, to] = periodOf(localStorage.getItem('scheme')?.match(/^[\d,]+$|^week$/)?.[0] || '1,16', localToday());
    const t = Object.fromEntries(totals(mine.filter(r => r.work_date >= from && r.work_date <= to)));
    const summary = infoCard('This cut-off', []), grid = el('div', '', 'tiles');
    for (const [label, value] of [['Present', t.Present], ['Absent', t.Absent], ['Leave', t.Leave], ['Late days', t['Late days']]]) {
      const box = el('div', '');
      box.append(el('b', e ? String(value) : '—'), el('span', label));
      grid.append(box);
    }
    summary.append(grid);
    if (e) {
      const all = el('button', 'View all →', 'link');
      all.type = 'button';
      all.onclick = () => pick(e.id);
      summary.firstChild.append(all);
    }
    cards = [infoCard('Basic information', [['id', 'Employee no.', e?.employee_no], ['mail', 'Email', d.email], ['phone', 'Phone', d.mobile],
      ['date', 'Date hired', friendly(d.date_hired)], ['pin', 'Address', d.address]], pen()), summary, activity(mine.slice(0, 3))];
  }
  $('cards').replaceChildren(...cards);
}
function setTab(name) { tab = name; renderProfile(); }
for (const b of $('tabs').children) b.onclick = () => setTab(b.dataset.tab);
// Bring the tab of a field with an error into view.
$('edit').addEventListener('reveal', ev => setTab(ev.target.closest('[data-tab]').dataset.tab));
let revealed = false;
$('edit').addEventListener('invalid', ev => {
  if (revealed) return;
  revealed = true;
  setTab(ev.target.closest('[data-tab]').dataset.tab);
  queueMicrotask(() => { revealed = false; });
}, true);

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
const loadPerson = () => loadFiles(canEdit() ? selected : null);
const discard = () => !touched || confirm('Discard unsaved changes?');
// Leaves editing and shows the stored record again.
function reset() {
  touched = adding = editMode = false;
  shownKey = undefined;
  if (reloadWaiting) location.reload();
}
function choose(id) {
  if (!discard()) return;
  reset();
  selected = id;
  tab = 'overview';
  $('find').value = '';
  $('find').blur();
  renderPeople(people);
  loadPerson();
}
$('find').oninput = showMatches;
$('find').onkeydown = ev => { if (ev.key === 'Enter' && found()[0]) choose(found()[0].id); };

const UNDOABLE = { employees: ['employee_no', 'name', 'pay_type', 'rate_centavos', 'active', 'profile'],
  attendance: ['status', 'late_minutes', 'ot_minutes', 'time_in', 'time_out', 'undertime_minutes', 'night_minutes'] };
async function restore(store, id, values) {
  const now = await get(id, store);
  if (!now) return false;
  await put({ ...now, ...values, conflict: null, error: null, dirty: true, stamp: crypto.randomUUID() }, store);
  if (store === 'employees') shownKey = undefined;
  document.activeElement?.blur();
  await render();
  sync();
  return true;
}
function savedToast(message, store, before, after) {
  if (!before) return toast(message);
  const pick = r => Object.fromEntries(UNDOABLE[store].map(k => [k, r[k]]));
  const offer = (text, action, to, from) => toast(text, { action, run: async () => {
    if (await restore(store, before.id, to)) offer(action === 'Undo' ? 'Change undone' : 'Change redone', action === 'Undo' ? 'Redo' : 'Undo', from, to);
  } });
  offer(message, 'Undo', pick(before), pick(after));
}
form.oninput = () => { touched = true; };
form.onsubmit = async ev => {
  ev.preventDefault();
  const f = form.elements, old = editing && await get(editing);
  await put({
    id: (selected = editing || crypto.randomUUID()),
    employee_no: f.employee_no.value.trim(), name: f.namedItem('name').value.trim(),
    pay_type: f.pay_type.value, rate_centavos: Math.round(Number(f.rate.value) * 100),
    active: f.active.checked ? 1 : 0, profile: readProfile(),
    // Based on the version that was on screen, so a newer server change is flagged, not overwritten.
    base_rev: old?.dirty ? old.base_rev : shownRev, conflict: old?.conflict ?? null,
    dirty: true, stamp: crypto.randomUUID()
  });
  reset();
  await render();
  loadPerson();
  savedToast(`Saved ${f.namedItem('name').value.trim()}`, 'employees', old, await get(selected, 'employees'));
  sync();
};
$('add').onclick = () => {
  if (!discard()) return;
  reset();
  adding = editMode = true;
  tab = 'employment';
  selected = null;
  fill(null, true);
  shownRev = 0;
  renderPeople(people);
  loadPerson();
  form.elements.employee_no.focus();
};
$('cancel').onclick = () => { if (!discard()) return; reset(); renderPeople(people); };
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
    if (touched) reloadWaiting = true; else location.reload();
  });
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const check = () => { if (navigator.onLine) { reg.update().catch(() => {}); sync(); } };
  addEventListener('online', check);
  setInterval(check, 600000); // every 10 minutes, to stay within D1's free daily reads
})();
