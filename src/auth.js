import { log } from './company.js';

// The browser stretches the password (PBKDF2) so the Worker stays within its 10 ms CPU limit.
// Only a hash of that result is stored.
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const ROLES = ['admin', 'hr', 'payroll', 'approver', 'manager', 'timekeeper', 'employee'];
const credentials = b => /^[a-z0-9._-]{3,40}$/.test(b?.username) && /^[0-9a-f]{64}$/.test(b?.proof);

export async function currentUser(req, db) {
  const token = req.headers.get('Authorization')?.slice(7);
  return token && db.prepare(`SELECT u.username, u.role, u.employee_id, u.company_id FROM sessions s JOIN users u
    ON u.username = s.username WHERE s.token = ? AND s.expires > ? AND u.active = 1`)
    .bind(await sha(token), Date.now()).first();
}

const save = async (db, b) => db.prepare(`INSERT INTO users (username, hash, role, employee_id, active, company_id)
  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET hash = excluded.hash, role = excluded.role,
  employee_id = excluded.employee_id, active = excluded.active, fails = 0, locked_until = 0`)
  .bind(b.username, await sha(b.username + b.proof), b.role, b.employee_id || null, b.active ? 1 : 0, b.company_id).run();

export async function authRoutes(path, req, env, json) {
  const db = env.DB, b = req.method === 'POST' ? await req.json().catch(() => null) : null;
  if (path === 'setup') { // creates or recovers an admin; needs the Cloudflare secret
    if (!env.ACCESS_KEY || b?.key !== env.ACCESS_KEY || !credentials(b)) return json({ error: 'Wrong access key or details' }, 403);
    // An existing username is recovered in its own company. A new one gets a new company.
    let company_id = (await db.prepare('SELECT company_id FROM users WHERE username = ?').bind(b.username).first())?.company_id;
    if (!company_id) {
      const first = !await db.prepare('SELECT 1 AS x FROM users LIMIT 1').first();
      const name = b.company?.trim().slice(0, 80);
      if (!first && !name) return json({ error: 'Enter the new company name' }, 400);
      company_id = first ? 'c1' : crypto.randomUUID();
      await db.prepare('INSERT INTO companies (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name')
        .bind(company_id, name || 'My Company').run();
    }
    await save(db, { ...b, role: 'admin', employee_id: null, active: true, company_id });
    return json({ ok: true });
  }
  if (path === 'login') {
    if (!credentials(b)) return json({ error: 'Wrong username or password' }, 403);
    const u = await db.prepare('SELECT * FROM users WHERE username = ?').bind(b.username).first();
    if (u?.locked_until > Date.now()) return json({ error: 'Too many attempts. Try again in 15 minutes' }, 429);
    if (!u || !u.active || u.hash !== await sha(b.username + b.proof)) {
      if (u) await db.prepare(`UPDATE users SET fails = CASE WHEN fails >= 4 THEN 0 ELSE fails + 1 END,
        locked_until = CASE WHEN fails >= 4 THEN ? ELSE 0 END WHERE username = ?`)
        .bind(Date.now() + 900000, u.username).run();
      return json({ error: 'Wrong username or password' }, 403);
    }
    const token = crypto.randomUUID() + crypto.randomUUID();
    await db.batch([
      db.prepare('UPDATE users SET fails = 0 WHERE username = ?').bind(u.username),
      db.prepare('INSERT INTO sessions (token, username, expires) VALUES (?, ?, ?)')
        .bind(await sha(token), u.username, Date.now() + 30 * 86400000)
    ]);
    return json({ token, username: u.username, role: u.role, employee_id: u.employee_id });
  }
  const me = await currentUser(req, db);
  if (!me) return json({ error: 'Please sign in again' }, 401);
  if (path === 'logout') {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(req.headers.get('Authorization').slice(7))).run();
    return json({ ok: true });
  }
  if (path === 'password') {
    const u = await db.prepare('SELECT hash FROM users WHERE username = ?').bind(me.username).first();
    if (!/^[0-9a-f]{64}$/.test(b?.next) || u.hash !== await sha(me.username + b.proof))
      return json({ error: 'Current password is wrong' }, 403);
    await db.batch([
      db.prepare('UPDATE users SET hash = ? WHERE username = ?').bind(await sha(me.username + b.next), me.username),
      db.prepare('DELETE FROM sessions WHERE username = ? AND token != ?')
        .bind(me.username, await sha(req.headers.get('Authorization').slice(7)))
    ]);
    return json({ ok: true });
  }
  // users
  if (me.role === 'employee') return json({ error: 'Not allowed' }, 403);
  if (!['admin', 'hr'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  if (!b) return json((await db.prepare('SELECT username, role, employee_id, active FROM users WHERE company_id = ?')
    .bind(me.company_id).all()).results.filter(u => me.role === 'admin' || u.role === 'employee'));
  if (!credentials(b) || !ROLES.includes(b.role) || (b.role === 'employee' && !b.employee_id))
    return json({ error: 'Check the username, password, role and employee' }, 400);
  const old = await db.prepare('SELECT role, company_id FROM users WHERE username = ?').bind(b.username).first();
  if (old && old.company_id !== me.company_id) return json({ error: 'Username is taken' }, 409);
  if (b.employee_id && !await db.prepare('SELECT 1 AS x FROM employees WHERE id = ? AND company_id = ?')
    .bind(b.employee_id, me.company_id).first()) return json({ error: 'Employee not found' }, 400);
  if (b.username === me.username ? (b.role !== me.role || !b.active)
      : me.role === 'hr' && (b.role !== 'employee' || (old && old.role !== 'employee')))
    return json({ error: 'Not allowed' }, 403);
  await save(db, { ...b, company_id: me.company_id });
  await log(db, me, 'account', b.username, `${b.role}${b.active ? '' : ', disabled'}`);
  await db.prepare('DELETE FROM sessions WHERE username = ?').bind(b.username).run();
  return json({ ok: true });
}
