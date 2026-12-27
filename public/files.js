// Photos and documents need a connection; they are not kept on the device.
async function fetchFile(id) {
  const f = await call('files?id=' + encodeURIComponent(id));
  return { name: f.name, url: `data:${f.mime};base64,${f.data}` };
}
async function renderFiles(employee, list, img) {
  list.replaceChildren();
  img.hidden = true;
  list.dataset.employee = employee || '';
  if (!employee) return;
  try {
    const files = await call('files?employee_id=' + encodeURIComponent(employee));
    if (list.dataset.employee !== employee) return;
    list.replaceChildren(...files.map(f => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${f.kind}: ${f.name}`;
      b.onclick = async () => {
        try {
          const { name, url } = await fetchFile(f.id);
          Object.assign(document.createElement('a'), { href: url, download: name }).click();
        } catch (err) { blockError(b, err.message); }
      };
      const li = document.createElement('li'); li.append(b);
      if (['admin', 'hr', 'payroll'].includes(session()?.role) && list.id === 'files') {
        const del = el('button', 'Delete');
        del.type = 'button';
        del.onclick = async () => {
          if (!confirm(`Delete ${f.name}?`)) return;
          try { await call('files', { remove: f.id }); toast('File deleted'); renderFiles(employee, list, img); } catch (err) { blockError(del, err.message); }
        };
        li.append(del);
      }
      return li;
    }));
    const photo = files.find(f => f.kind === 'photo');
    if (!photo) return;
    const { url } = await fetchFile(photo.id);
    if (list.dataset.employee === employee) { img.src = url; img.hidden = false; }
  } catch { list.replaceChildren(item('Files are available when online.')); }
}
function loadFiles(employee) {
  $('files-box').hidden = !employee;
  $('uploads').hidden = !['admin', 'hr', 'payroll'].includes(session()?.role);
  renderFiles(employee, $('files'), $('photo'));
}

const base64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
async function shrink(file) {
  const bmp = await createImageBitmap(file), scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: bmp.width * scale, height: bmp.height * scale });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
}
for (const [input, kind] of [['photo-input', 'photo'], ['doc-input', 'document']]) $(input).onchange = async ev => {
  const file = ev.target.files[0], employee = $('files').dataset.employee;
  if (!file) return;
  const note = $('file-note');
  note.textContent = 'Uploading…';
  try {
    const blob = kind === 'photo' ? await shrink(file) : file;
    if (blob.size > 1500000) throw new Error('The file is larger than 1.5 MB');
    await call('files', { employee_id: employee, kind, name: file.name, mime: blob.type, data: await base64(blob) });
    note.textContent = 'Uploaded';
    loadFiles(employee);
  } catch (err) { note.textContent = err.message; }
  ev.target.value = '';
};

async function loadScripts() {
  $('script-box').hidden = session().role !== 'admin';
  if ($('script-box').hidden) return;
  try {
    const list = await call('scripts'), mail = list.filter(s => s.kind === 'mail');
    const total = k => mail.reduce((n, s) => n + s[k], 0);
    $('mail-total').textContent = `Company email today: ${total('used')} of ${total('limit')}`;
    $('script-list').replaceChildren(...list.map(s => {
      const li = item(`${s.kind}: ${s.label}${s.kind === 'mail' ? ` (${s.plan}, ${s.used} of ${s.limit} today)` : ''} `), b = document.createElement('button');
      b.textContent = 'Remove';
      b.onclick = async () => { await call('scripts', { remove: s.id }).catch(err => blockError(b, err.message)); loadScripts(); };
      li.append(b); return li;
    }));
  } catch { $('script-list').replaceChildren(item('Connect to the internet to manage scripts.')); }
}
$('script').onsubmit = async ev => {
  ev.preventDefault();
  try {
    await call('scripts', Object.fromEntries(new FormData(ev.target)));
    ev.target.reset();
    loadScripts();
    toast('Script saved');
  } catch (err) { formError($('script'), err.message); }
};
$('mail-test').onsubmit = async ev => {
  ev.preventDefault();
  try { toast('Test sent using ' + (await call('mail-test', { to: ev.target.elements.to.value })).used); loadScripts(); }
  catch (err) { formError(ev.target, err.message, 'to'); }
};

// Load the code ahead of the tap so that copying also works on iPhone.
for (const name of ['mailer', 'storage']) {
  const box = $('code-' + name), button = $('copy-' + name);
  fetch(`gas/${name}.gs`).then(r => r.text()).then(t => { box.value = t; });
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(box.value); toast('Code copied'); }
    catch { box.select(); blockError(button, 'Select all and copy the code'); }
  };
}
$('make-secret').onclick = () => {
  const value = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  $('secret-out').value = $('script').elements.secret.value = value;
};
