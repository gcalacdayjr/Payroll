const $ = id => document.getElementById(id);
const form = $('edit');
let db, editing = null, syncing = false, reloadWaiting = false;
const key = () => localStorage.getItem('key');

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('payroll', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('employees', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const tx = (mode, fn) => new Promise((ok, no) => {
  const t = db.transaction('employees', mode);
  const r = fn(t.objectStore('employees'));
  t.oncomplete = () => ok(r && r.result);
  t.onerror = t.onabort = () => no(t.error);
});
const all = () => tx('readonly', s => s.getAll());
const get = id => tx('readonly', s => s.get(id));
const put = e => tx('readwrite', s => s.put(e));

const api = (method, body) => fetch('/api/employees', {
  method, body: body && JSON.stringify(body),
  headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' }
});

function show() {
  $('login').hidden = !!key();
  $('app').hidden = !key();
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
      if (i === 1) {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = () => edit(e);
        td.append(b);
      } else td.textContent = text;
    });
    if (e.conflict) for (const [label, mine] of [['Keep mine', true], ['Use server', false]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = async () => {
        await put(mine ? { ...e, base_rev: e.conflict.rev, conflict: null }
                       : { ...e.conflict, base_rev: e.conflict.rev });
        sync();
      };
      tr.insertCell().append(b);
    }
    return tr;
  }));
  const waiting = list.filter(e => e.dirty).length;
  $('status').textContent = message ||
    (navigator.onLine ? 'Online' : 'Offline') + (waiting ? `, ${waiting} waiting to upload` : '');
}

async function sync() {
  if (syncing || !key() || !navigator.onLine) return render();
  syncing = true;
  let message;
  try {
    for (const e of (await all()).filter(x => x.dirty && !x.conflict)) {
      const res = await api('PUT', e);
      if (res.status === 401) throw new Error('Wrong access key');
      const data = await res.json();
      const now = await get(e.id);
      const changed = now.stamp !== e.stamp; // edited while uploading
      if (res.ok) await put(changed ? { ...now, base_rev: data.rev } : { ...data, base_rev: data.rev });
      else if (res.status === 409) await put({ ...now, conflict: data.server });
      else await put({ ...now, error: data.error });
    }
    const res = await api('GET');
    if (res.status === 401) throw new Error('Wrong access key');
    if (!res.ok) throw new Error('Server error, will retry');
    for (const r of await res.json()) {
      const local = await get(r.id);
      if (!local?.dirty) await put({ ...r, base_rev: r.rev });
    }
  } catch (err) {
    message = err.message;
    if (message === 'Wrong access key') { localStorage.removeItem('key'); show(); }
  }
  syncing = false;
  render(message);
}

function edit(e) {
  editing = e.id;
  for (const k of ['employee_no', 'name', 'pay_type']) form[k].value = e[k];
  form.rate.value = e.rate_centavos / 100;
  form.active.checked = !!e.active;
  form.name.focus();
}

form.onsubmit = async ev => {
  ev.preventDefault();
  const old = editing && await get(editing);
  await put({
    id: editing || crypto.randomUUID(),
    employee_no: form.employee_no.value.trim(), name: form.elements.name.value.trim(),
    pay_type: form.pay_type.value, rate_centavos: Math.round(Number(form.rate.value) * 100),
    active: form.active.checked ? 1 : 0,
    base_rev: old?.base_rev ?? 0, conflict: old?.conflict ?? null,
    dirty: true, stamp: crypto.randomUUID()
  });
  form.reset();
  sync();
};
form.onreset = () => {
  editing = null;
  if (reloadWaiting) setTimeout(() => location.reload());
};
$('login').onsubmit = ev => {
  ev.preventDefault();
  localStorage.setItem('key', $('key').value);
  $('key').value = '';
  show();
  sync();
};
$('signout').onclick = async () => {
  if ((await all()).some(e => e.dirty)) return render('Upload waiting changes before signing out');
  await tx('readwrite', s => s.clear());
  localStorage.removeItem('key');
  show();
};

(async () => {
  db = await open();
  $('version').textContent = 'Version ' + APP_VERSION;
  show();
  sync();
  addEventListener('online', sync);
  addEventListener('offline', () => render());
  if (!('serviceWorker' in navigator)) return;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker) return;
    const typing = form.employee_no.value || form.elements.name.value || form.rate.value;
    if (typing) reloadWaiting = true; else location.reload();
  });
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const check = () => { if (navigator.onLine) { reg.update().catch(() => {}); sync(); } };
  addEventListener('online', check);
  setInterval(check, 60000);
})();
