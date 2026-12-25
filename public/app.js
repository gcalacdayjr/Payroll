const $ = id => document.getElementById(id);
const form = $('edit');
const STORES = ['employees', 'attendance'];
let db, editing = null, syncing = false, again = false, reloadWaiting = false;
const PROFILE = {
  'Personal': { birth_date: 'date', sex: ['female', 'male'], civil_status: ['single', 'married', 'widowed', 'separated'],
    mobile: 'tel', email: 'email', address: 'text' },
  'Employment': { date_hired: 'date', position: 'text', department: 'text',
    employment_status: ['probationary', 'regular', 'project', 'fixed-term', 'separated'], date_separated: 'date' },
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
const key = () => localStorage.getItem('key');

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

function show() {
  $('login').hidden = !!key();
  $('app').hidden = !key();
  $('signout').hidden = !key();
}

async function render(message) {
  const list = (await all()).sort((a, b) => a.name.localeCompare(b.name));
  $('rows').replaceChildren(...list.map(e => {
    const tr = document.createElement('tr');
    const cells = [e.employee_no, e.name, e.pay_type,
      (e.rate_centavos / 100).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' }),
      e.conflict ? 'Conflict' : e.error ? e.error : e.dirty ? 'Waiting to upload' : e.active ? 'Active' : 'Inactive'];
    cells.forEach((text, i) => {
      const td = tr.insertCell();
      if (i === 3) td.className = 'num';
      if (i === 4) td.dataset.s = text;
      if (i === 1) {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = () => edit(e);
        td.append(b);
      } else td.textContent = text;
    });
    if (e.conflict) tr.insertCell().append(...keepOrTake(e, 'employees'));
    return tr;
  }));
  const records = await all('attendance');
  renderAttendance(list, records);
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

function renderAttendance(employees, records) {
  const body = $('days'), date = $('date').value;
  // Do not rebuild the sheet while someone is typing in it.
  if (body.contains(document.activeElement) && body.dataset.date === date) return;
  body.dataset.date = date;
  body.replaceChildren(...employees.filter(e => e.active).map(e => {
    const id = `${e.id}_${date}`, rec = records.find(r => r.id === id);
    const tr = document.createElement('tr');
    tr.insertCell().textContent = e.name;
    const status = document.createElement('select');
    status.append(new Option('not recorded', ''), ...['present', 'absent', 'leave', 'restday'].map(v => new Option(v)));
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
      tr.insertCell().append(el);
    }
    const note = tr.insertCell();
    note.textContent = rec?.conflict ? `Conflict (server: ${rec.conflict.status}, late ${rec.conflict.late_minutes}, OT ${rec.conflict.ot_minutes}) `
      : rec?.error || (rec?.dirty ? 'Waiting to upload' : '');
    if (rec?.conflict) note.append(...keepOrTake(rec, 'attendance'));
    return tr;
  }));
}

async function syncStore(store) {
  for (const e of (await all(store)).filter(x => x.dirty && !x.conflict)) {
    const res = await api(store, 'PUT', e);
    if (res.status === 401) throw new Error('Wrong access key');
    if (res.status >= 500) throw new Error('Server error, will retry');
    const data = await res.json();
    const now = await get(e.id, store);
    const changed = now.stamp !== e.stamp; // edited while uploading
    if (res.ok) await put(changed ? { ...now, base_rev: data.rev } : { ...data, base_rev: data.rev }, store);
    else if (res.status === 409) await put({ ...now, conflict: data.server }, store);
    else await put({ ...now, error: data.error }, store);
  }
  const res = await api(store, 'GET');
  if (res.status === 401) throw new Error('Wrong access key');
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
    if (message === 'Wrong access key') { localStorage.removeItem('key'); show(); }
  }
  syncing = false;
  await render(message);
  if (again) { again = false; if (!message) sync(); }
}

function edit(e) {
  editing = e.id;
  for (const k of ['employee_no', 'name', 'pay_type']) form[k].value = e[k];
  form.rate.value = e.rate_centavos / 100;
  form.active.checked = !!e.active;
  fillProfile(e.profile);
  $('dialog').showModal();
}

form.onsubmit = async ev => {
  ev.preventDefault();
  const old = editing && await get(editing);
  await put({
    id: editing || crypto.randomUUID(),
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
$('add').onclick = () => { form.reset(); $('dialog').showModal(); };
$('cancel').onclick = () => $('dialog').close();
$('dialog').onclose = () => form.reset();
$('login').onsubmit = ev => {
  ev.preventDefault();
  localStorage.setItem('key', $('key').value);
  $('key').value = '';
  show();
  sync();
};
$('signout').onclick = async () => {
  for (const store of STORES)
    if ((await all(store)).some(e => e.dirty)) return render('Upload waiting changes before signing out');
  for (const store of STORES) await tx('readwrite', s => s.clear(), store);
  localStorage.removeItem('key');
  show();
};
const today = new Date();
$('date').value = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
$('date').onchange = () => render();
for (const tab of ['employees', 'attendance']) $('tab-' + tab).onclick = () => {
  for (const t of ['employees', 'attendance']) {
    $('view-' + t).hidden = t !== tab;
    $('tab-' + t).setAttribute('aria-current', t === tab);
  }
};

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
  setInterval(check, 60000);
})();
