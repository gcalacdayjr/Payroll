import { ensureSchema } from './schema.js';
import { authRoutes, currentUser } from './auth.js';
import { payrunRoutes } from './payrun.js';
import { markReview, approvalRoutes } from './review.js';
import { leaveRoutes } from './leave.js';
import { payslipRoutes } from './payslips.js';
import { itemRoutes } from './items.js';
import { thirteenthRoutes } from './thirteenth.js';
import { reportRoutes } from './reports.js';
import { finalPayRoutes } from './finalpay.js';
import { workflowRoutes } from './workflow.js';
import { fileRoutes } from './files.js';
import { companyRoutes, log, EDIT_EMPLOYEES, EDIT_ATTENDANCE } from './company.js';

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const count = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max;

const TABLES = {
  employees: {
    fields: ['employee_no', 'name', 'pay_type', 'rate_centavos', 'active', 'profile'],
    list: 'SELECT * FROM employees WHERE company_id = ?',
    valid: e => e.employee_no && e.name && ['monthly', 'daily', 'hourly'].includes(e.pay_type) &&
      count(e.rate_centavos) &&
      (e.profile === undefined || (typeof e.profile === 'string' && e.profile.length <= 20000))
  },
  attendance: {
    fields: ['employee_id', 'work_date', 'status', 'late_minutes', 'ot_minutes', 'time_in', 'time_out', 'undertime_minutes', 'night_minutes'],
    list: "SELECT * FROM attendance WHERE company_id = ? AND work_date >= date('now', '-62 days')",
    valid: a => a.id === `${a.employee_id}_${a.work_date}` && /^\d{4}-\d\d-\d\d$/.test(a.work_date) &&
      ['present', 'absent', 'leave', 'restday'].includes(a.status) &&
      count(a.late_minutes, 1440) && count(a.ot_minutes, 1440) &&
      [a.time_in, a.time_out].every(t => t === undefined || /^(([01]\d|2[0-3]):[0-5]\d)?$/.test(t)) &&
      [a.undertime_minutes, a.night_minutes].every(n => n === undefined || count(n, 1440))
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
    if (['scripts', 'mail-test', 'files'].includes(name)) return fileRoutes(name, req, env.DB, user, json);
    if (name === 'payruns') return payrunRoutes(req, env.DB, user, json);
    if (name === 'approvals') return approvalRoutes(req, env.DB, user, json);
    if (name === 'leave') return leaveRoutes(req, env.DB, user, json);
    if (name === 'payslips') return payslipRoutes(req, env.DB, user, json);
    if (name === 'items') return itemRoutes(req, env.DB, user, json);
    if (name === 'thirteenth') return thirteenthRoutes(req, env.DB, user, json);
    if (name === 'reports') return reportRoutes(req, env.DB, user, json);
    if (name === 'finalpay') return finalPayRoutes(req, env.DB, user, json);
    if (name === 'backup') {
      if (user.role !== 'admin') return json({ error: 'Not allowed' }, 403);
      const out = { at: new Date().toISOString() };
      // Password hashes, sessions and script secrets are left out.
      for (const table of ['employees', 'attendance', 'org_items', 'leave_requests', 'pay_runs', 'paid_days', 'payslips', 'pay_items', 'loan_payments', 'thirteenth', 'files', 'audit_log'])
        out[table] = (await env.DB.prepare(table === 'loan_payments' ? 'SELECT * FROM loan_payments WHERE item_id IN (SELECT id FROM pay_items WHERE company_id = ?)'
          : `SELECT * FROM ${table} WHERE company_id = ?`).bind(user.company_id).all()).results;
      return json(out);
    }
    if (name === 'workflow') return workflowRoutes(req, env.DB, user, json);
    if (name === 'org' || name === 'audit') return companyRoutes(name, req, env.DB, user, json);
    if (!Object.hasOwn(TABLES, name)) return json({ error: 'Not found' }, 404);
    const { fields, list, valid } = TABLES[name];

    const company = user.company_id;
    // A manager linked to an employee record with a department works only with that department.
    let team = null;
    if (user.role === 'manager' && user.employee_id) {
      const dept = (await env.DB.prepare("SELECT json_extract(profile, '$.department') AS d FROM employees WHERE id = ? AND company_id = ?")
        .bind(user.employee_id, company).first())?.d;
      if (dept) team = new Set((await env.DB.prepare("SELECT id FROM employees WHERE company_id = ? AND json_extract(profile, '$.department') = ?")
        .bind(company, dept).all()).results.map(x => x.id));
    }
    if (req.method === 'GET') {
      let { results } = await env.DB.prepare(list).bind(company).all();
      if (user.role === 'employee') {
        const own = name === 'employees' ? 'id' : 'employee_id';
        results = results.filter(x => x[own] === user.employee_id);
      }
      // Attendance-only roles never receive pay or personal details.
      if (name === 'employees' && ['manager', 'timekeeper'].includes(user.role))
        results = results.map(({ id, employee_no, name, active, rev }) => ({ id, employee_no, name, active, rev }));
      if (team) results = results.filter(x => team.has(name === 'employees' ? x.id : x.employee_id));
      return json(results);
    }
    if (!(name === 'employees' ? EDIT_EMPLOYEES : EDIT_ATTENDANCE).includes(user.role)) return json({ error: 'Not allowed' }, 403);
    if (req.method !== 'PUT') return json({ error: 'Method not allowed' }, 405);

    const r = await req.json().catch(() => null);
    if (!r || !r.id || !valid(r)) return json({ error: 'Invalid record' }, 400);
    if (name === 'employees') r.active = r.active ? 1 : 0;

    if (name === 'attendance' && !await env.DB.prepare('SELECT 1 AS x FROM employees WHERE id = ? AND company_id = ?')
      .bind(r.employee_id, company).first()) return json({ error: 'Employee not found' }, 400);
    if (team && name === 'attendance' && !team.has(r.employee_id)) return json({ error: 'Not in your department' }, 403);
    const find = () => env.DB.prepare(`SELECT * FROM ${name} WHERE id = ? AND company_id = ?`).bind(r.id, company).first();
    const old = await find();
    // Older app versions send no profile; keep the stored one.
    if (name === 'employees') r.profile ??= old?.profile ?? '{}';
    // Older app versions send no times; keep the stored ones.
    if (name === 'attendance') for (const k of ['time_in', 'time_out']) r[k] ??= old?.[k] ?? '';
    if (name === 'attendance') for (const k of ['undertime_minutes', 'night_minutes']) r[k] ??= old?.[k] ?? 0;
    // A repeated upload of the same data succeeds without a second write.
    if (old && fields.every(k => old[k] === r[k])) return json(old);

    // Attendance that was already paid for (up to the day of the pay run) is locked.
    if (name === 'attendance' && await env.DB.prepare(`SELECT 1 AS x FROM paid_days p JOIN pay_runs y ON y.id = p.run_id
        WHERE p.company_id = ? AND p.employee_id = ? AND p.work_date = ? AND p.work_date <= substr(y.at, 1, 10)`)
        .bind(company, r.employee_id, r.work_date).first())
      return json({ error: 'That day is already paid. Void the pay run to change it', server: old }, 423);
    const values = fields.map(k => r[k]);
    const now = new Date().toISOString();
    const res = old
      ? await env.DB.prepare(`UPDATE ${name} SET ${fields.map(k => k + ' = ?').join(', ')},
          rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ? AND company_id = ?`)
          .bind(...values, now, r.id, r.base_rev ?? 0, company).run()
      : await env.DB.prepare(`INSERT OR IGNORE INTO ${name} (id, ${fields.join(', ')}, updated_at, company_id)
          VALUES (?, ${fields.map(() => '?').join(', ')}, ?, ?)`).bind(r.id, ...values, now, company).run();
    const saved = await find();
    if (!saved) return json({ error: 'Not allowed' }, 403);
    if (res.meta.changes) {
      const changed = Object.fromEntries(fields.filter(k => old?.[k] !== r[k])
        .map(k => [k, k === 'profile' ? 'updated' : [old?.[k] ?? null, r[k]]]));
      await log(env.DB, user, name, r.id, JSON.stringify(changed));
    }
    if (res.meta.changes && name === 'attendance') return json(await markReview(env.DB, user, old, saved));
    return res.meta.changes ? json(saved) : json({ error: 'conflict', server: saved }, 409);
  }
};
