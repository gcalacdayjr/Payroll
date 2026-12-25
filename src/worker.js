import { ensureSchema } from './schema.js';
import { authRoutes, currentUser } from './auth.js';

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const count = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max;

const TABLES = {
  employees: {
    fields: ['employee_no', 'name', 'pay_type', 'rate_centavos', 'active', 'profile'],
    list: 'SELECT * FROM employees',
    valid: e => e.employee_no && e.name && ['monthly', 'daily', 'hourly'].includes(e.pay_type) &&
      count(e.rate_centavos) &&
      (e.profile === undefined || (typeof e.profile === 'string' && e.profile.length <= 20000))
  },
  attendance: {
    fields: ['employee_id', 'work_date', 'status', 'late_minutes', 'ot_minutes'],
    list: "SELECT * FROM attendance WHERE work_date >= date('now', '-62 days')",
    valid: a => a.id === `${a.employee_id}_${a.work_date}` && /^\d{4}-\d\d-\d\d$/.test(a.work_date) &&
      ['present', 'absent', 'leave', 'restday'].includes(a.status) &&
      count(a.late_minutes, 1440) && count(a.ot_minutes, 1440)
  }
};

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    const name = pathname.slice(5);
    await ensureSchema(env.DB);
    if (['setup', 'login', 'logout', 'users', 'password'].includes(name)) return authRoutes(name, req, env, json);
    const user = await currentUser(req, env.DB);
    if (!user) return json({ error: 'Please sign in again' }, 401);
    if (!Object.hasOwn(TABLES, name)) return json({ error: 'Not found' }, 404);
    const { fields, list, valid } = TABLES[name];

    if (req.method === 'GET') {
      if (user.role !== 'employee') return json((await env.DB.prepare(list).all()).results);
      const own = name === 'employees' ? 'id' : 'employee_id';
      return json((await env.DB.prepare(`SELECT * FROM (${list}) WHERE ${own} = ?`).bind(user.employee_id).all()).results);
    }
    if (user.role === 'employee') return json({ error: 'Not allowed' }, 403);
    if (req.method !== 'PUT') return json({ error: 'Method not allowed' }, 405);

    const r = await req.json().catch(() => null);
    if (!r || !r.id || !valid(r)) return json({ error: 'Invalid record' }, 400);
    if (name === 'employees') r.active = r.active ? 1 : 0;

    const find = () => env.DB.prepare(`SELECT * FROM ${name} WHERE id = ?`).bind(r.id).first();
    const old = await find();
    // Older app versions send no profile; keep the stored one.
    if (name === 'employees') r.profile ??= old?.profile ?? '{}';
    // A repeated upload of the same data succeeds without a second write.
    if (old && fields.every(k => old[k] === r[k])) return json(old);

    const values = fields.map(k => r[k]);
    const now = new Date().toISOString();
    const res = old
      ? await env.DB.prepare(`UPDATE ${name} SET ${fields.map(k => k + ' = ?').join(', ')},
          rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?`)
          .bind(...values, now, r.id, r.base_rev ?? 0).run()
      : await env.DB.prepare(`INSERT OR IGNORE INTO ${name} (id, ${fields.join(', ')}, updated_at)
          VALUES (?, ${fields.map(() => '?').join(', ')}, ?)`).bind(r.id, ...values, now).run();
    const saved = await find();
    return res.meta.changes ? json(saved) : json({ error: 'conflict', server: saved }, 409);
  }
};
