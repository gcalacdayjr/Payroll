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
        } catch (err) { render(err.message); }
      };
      const li = document.createElement('li'); li.append(b); return li;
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
    $('script-list').replaceChildren(...(await call('scripts')).map(s => {
      const li = item(`${s.kind}: ${s.label} `), b = document.createElement('button');
      b.textContent = 'Remove';
      b.onclick = async () => { await call('scripts', { remove: s.id }).catch(err => render(err.message)); loadScripts(); };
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
    render('Saved');
  } catch (err) { render(err.message); }
};
$('mail-test').onsubmit = async ev => {
  ev.preventDefault();
  try { render('Test sent using ' + (await call('mail-test', { to: ev.target.elements.to.value })).used); }
  catch (err) { render(err.message); }
};
