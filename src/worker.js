const F = ['employee_no', 'name', 'pay_type', 'rate_centavos', 'active'];
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    if (!env.ACCESS_KEY || req.headers.get('Authorization') !== `Bearer ${env.ACCESS_KEY}`)
      return json({ error: 'Wrong access key' }, 401);
    if (pathname !== '/api/employees') return json({ error: 'Not found' }, 404);

    if (req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM employees').all();
      return json(results);
    }
    if (req.method !== 'PUT') return json({ error: 'Method not allowed' }, 405);

    const e = await req.json().catch(() => null);
    if (!e || !e.id || !e.employee_no || !e.name ||
        !['monthly', 'daily', 'hourly'].includes(e.pay_type) ||
        !Number.isSafeInteger(e.rate_centavos) || e.rate_centavos < 0)
      return json({ error: 'Invalid employee' }, 400);
    e.active = e.active ? 1 : 0;

    const find = () => env.DB.prepare('SELECT * FROM employees WHERE id = ?').bind(e.id).first();
    const old = await find();
    // A repeated upload of the same data succeeds without a second write.
    if (old && F.every(k => old[k] === e[k])) return json(old);

    const values = F.map(k => e[k]);
    const now = new Date().toISOString();
    const res = old
      ? await env.DB.prepare(`UPDATE employees SET ${F.map(k => k + ' = ?').join(', ')},
          rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?`)
          .bind(...values, now, e.id, e.base_rev ?? 0).run()
      : await env.DB.prepare(`INSERT OR IGNORE INTO employees (id, ${F.join(', ')}, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(e.id, ...values, now).run();
    const saved = await find();
    return res.meta.changes ? json(saved) : json({ error: 'conflict', server: saved }, 409);
  }
};
