import { log, EDIT_EMPLOYEES } from './company.js';

const callGas = async (script, payload) => (await fetch(script.url,
  { method: 'POST', body: JSON.stringify({ ...payload, secret: script.secret }) })).json();
const scripts = async (db, company, kind) => (await db.prepare(
  'SELECT * FROM gas_scripts WHERE company_id = ? AND kind = ? AND active = 1 ORDER BY label').bind(company, kind).all()).results;

const LIMIT = { free: 100, workspace: 1500 };
// Google counts over 24 hours from the first send.
const usage = s => Date.now() - s.window_start < 86400000 ? s.sent : 0;

// Uses mail1, mail2, ... in order. Moves on only when a script has sent nothing.
export async function sendMail(db, company, mail) {
  for (const s of await scripts(db, company, 'mail')) {
    const used = usage(s);
    if (used >= LIMIT[s.plan]) continue;
    const res = await callGas(s, mail);
    if (res.ok || res.quota)
      await db.prepare('UPDATE gas_scripts SET sent = ?, window_start = ? WHERE id = ?')
        .bind(res.ok ? used + 1 : LIMIT[s.plan], used ? s.window_start : Date.now(), s.id).run();
    if (res.ok) return s.label;
    if (!res.quota && res.error !== 'Wrong secret') break;
  }
  throw new Error('No mail script could send. Check the scripts and daily limits');
}

export async function fileRoutes(name, req, db, me, json) {
  const url = new URL(req.url), company = me.company_id;
  const b = req.method === 'POST' ? await req.json().catch(() => null) : null;

  if (name === 'scripts' || name === 'mail-test') {
    if (me.role !== 'admin') return json({ error: 'Not allowed' }, 403);
    if (name === 'mail-test') {
      if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(b?.to)) return json({ error: 'Enter one email address' }, 400);
      try {
        return json({ used: await sendMail(db, company, { to: b.to, subject: 'Payroll test email', body: 'Your mail script works.' }) });
      } catch (err) { return json({ error: err.message }, 502); }
    }
    if (!b) return json((await db.prepare('SELECT * FROM gas_scripts WHERE company_id = ? AND active = 1 ORDER BY kind, label')
      .bind(company).all()).results.map(s => ({ id: s.id, kind: s.kind, label: s.label, plan: s.plan,
        used: usage(s), limit: LIMIT[s.plan] })));
    if (b.remove) {
      await db.prepare('UPDATE gas_scripts SET active = 0 WHERE id = ? AND company_id = ?').bind(b.remove, company).run();
    } else {
      if (!['mail', 'storage'].includes(b.kind) || !b.label?.trim() || !(b.secret?.length >= 30) || !Object.hasOwn(LIMIT, b.plan ?? 'free') ||
          !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(b.url))
        return json({ error: 'Check the name, web app link and secret (30+ characters)' }, 400);
      await db.prepare(`INSERT INTO gas_scripts (id, company_id, kind, label, url, secret, plan) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(company_id, kind, label) DO UPDATE SET url = excluded.url, secret = excluded.secret, plan = excluded.plan, active = 1`)
        .bind(crypto.randomUUID(), company, b.kind, b.label.trim().slice(0, 40), b.url, b.secret, b.plan ?? 'free').run();
    }
    await log(db, me, 'script', b.label || b.remove, b.remove ? 'removed' : b.kind);
    return json({ ok: true });
  }

  const staff = EDIT_EMPLOYEES.includes(me.role);
  const allowed = employee => staff || (me.role === 'employee' && employee === me.employee_id);
  // Signed Form 2316: only the payroll master or an admin, and the employee it belongs to.
  const master = ['admin', 'payroll'].includes(me.role);
  const may2316 = employee => master || employee === me.employee_id;
  if (!b && url.searchParams.has('id')) {
    const f = await db.prepare('SELECT * FROM files WHERE id = ? AND company_id = ?').bind(url.searchParams.get('id'), company).first();
    if (!f || !allowed(f.employee_id) || (f.kind === '2316' && !may2316(f.employee_id))) return json({ error: 'Not found' }, 404);
    const script = await db.prepare('SELECT * FROM gas_scripts WHERE id = ?').bind(f.script_id).first();
    const res = await callGas(script, { action: 'get', id: f.drive_id }).catch(() => ({}));
    return res.ok ? json({ name: f.name, mime: f.mime, data: res.data }) : json({ error: 'File storage did not respond' }, 502);
  }
  if (!b) {
    const employee = url.searchParams.get('employee_id');
    if (!allowed(employee)) return json({ error: 'Not allowed' }, 403);
    return json((await db.prepare('SELECT id, kind, name, at FROM files WHERE company_id = ? AND employee_id = ? ORDER BY at DESC')
      .bind(company, employee).all()).results.filter(f => f.kind !== '2316' || may2316(employee)));
  }
  if (!staff) return json({ error: 'Not allowed' }, 403);
  if (b.remove) {
    const f = await db.prepare('SELECT * FROM files WHERE id = ? AND company_id = ?').bind(b.remove, company).first();
    if (!f || (f.kind === '2316' && !master)) return json({ error: 'Not allowed' }, 403);
    const script = await db.prepare('SELECT * FROM gas_scripts WHERE id = ?').bind(f.script_id).first();
    const res = await callGas(script, { action: 'delete', id: f.drive_id }).catch(() => ({}));
    // An older storage script has no delete action and would answer as for a download.
    if (!res.deleted) return json({ error: 'Not deleted. Update and redeploy the storage script' }, 502);
    await db.prepare('DELETE FROM files WHERE id = ?').bind(f.id).run();
    await log(db, me, 'file deleted', f.employee_id, f.name);
    return json({ ok: true });
  }
  if (b.kind === '2316' && (!master || b.mime !== 'application/pdf'))
    return json({ error: 'Only the payroll master or an admin uploads the signed PDF' }, 403);
  if (!['photo', 'document', '2316'].includes(b.kind) || !['image/jpeg', 'image/png', 'application/pdf'].includes(b.mime) ||
      typeof b.data !== 'string' || b.data.length > 2000000) return json({ error: 'Use a PDF, JPG or PNG up to 1.5 MB' }, 400);
  if (!await db.prepare('SELECT 1 AS x FROM employees WHERE id = ? AND company_id = ?').bind(b.employee_id, company).first())
    return json({ error: 'Save and upload the employee first' }, 400);
  const [store] = await scripts(db, company, 'storage');
  if (!store) return json({ error: 'No file storage script. An admin can add one under Company' }, 400);
  const fileName = String(b.name).slice(0, 100);
  const res = await callGas(store, { action: 'put', name: `${b.employee_id}-${fileName}`, mime: b.mime, data: b.data }).catch(() => ({}));
  if (!res.ok) return json({ error: res.error || 'File storage did not respond' }, 502);
  await db.prepare('INSERT INTO files (id, company_id, employee_id, kind, name, mime, script_id, drive_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), company, b.employee_id, b.kind, fileName, b.mime, store.id, res.id, new Date().toISOString()).run();
  await log(db, me, 'file', b.employee_id, `${b.kind}: ${fileName}`);
  return json({ ok: true });
}
