import { log } from './company.js';

const APPROVERS = ['admin', 'hr', 'approver', 'manager'];
const day = /^\d{4}-\d\d-\d\d$/;
const next = d => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const weekday = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();

// Leave types come from Company Setup ("days paid|unpaid"). Without any, 5 days of service incentive leave.
async function types(db, company) {
  const { results } = await db.prepare("SELECT name, details FROM org_items WHERE company_id = ? AND type = 'leave' ORDER BY name").bind(company).all();
  return results.length ? results.map(r => ({ name: r.name, days: +r.details.split(' ')[0], paid: !r.details.endsWith('unpaid') }))
    : [{ name: 'Service incentive leave', days: 5, paid: true }];
}
// Working days in the range: the employee's rest day is not counted.
function workdays(from, to, rest) {
  const out = [];
  for (let d = from, i = 0; d <= to && i < 62; d = next(d), i++) if (weekday(d) !== rest) out.push(d);
  return out;
}

export async function leaveRoutes(req, db, me, json) {
  const company = me.company_id, staff = me.role !== 'employee';
  if (req.method === 'GET') {
    const id = staff ? new URL(req.url).searchParams.get('employee_id') || me.employee_id : me.employee_id;
    const year = new Date(Date.now() + 8 * 3600000).getUTCFullYear();
    const { results } = await db.prepare(`SELECT l.*, e.name FROM leave_requests l JOIN employees e ON e.id = l.employee_id
      WHERE l.company_id = ? ${staff ? '' : 'AND l.employee_id = ?'} ORDER BY l.from_date DESC LIMIT 100`)
      .bind(...(staff ? [company] : [company, me.employee_id])).all();
    const used = (await db.prepare(`SELECT type, SUM(days) AS days FROM leave_requests WHERE company_id = ? AND employee_id = ?
      AND status = 'approved' AND substr(from_date, 1, 4) = ? GROUP BY type`).bind(company, id ?? '', String(year)).all()).results;
    const balances = (await types(db, company)).map(t => ({ ...t, left: t.days - (used.find(u => u.type === t.name)?.days ?? 0) }));
    return json({ requests: results, balances });
  }
  const b = await req.json().catch(() => null);
  if (b?.decide) {
    const r = await db.prepare("SELECT * FROM leave_requests WHERE id = ? AND company_id = ? AND status IN ('pending','approved')")
      .bind(b.decide, company).first();
    if (!r) return json({ error: 'Request not found' }, 404);
    // The person who filed may cancel a request that is still pending.
    const cancel = !b.approve && r.status === 'pending' && r.filed_by === me.username;
    if (!cancel) {
      if (!APPROVERS.includes(me.role) || r.status !== 'pending') return json({ error: 'Not allowed' }, 403);
      if ((r.filed_by === me.username || r.employee_id === me.employee_id) && await db.prepare(
        "SELECT 1 AS x FROM users WHERE company_id = ? AND active = 1 AND role IN ('admin','hr','approver','manager') AND username != ?")
        .bind(company, me.username).first()) return json({ error: 'Someone else must approve your own leave' }, 403);
    }
    const queries = [db.prepare('UPDATE leave_requests SET status = ?, decided_by = ? WHERE id = ?')
      .bind(b.approve ? 'approved' : cancel ? 'cancelled' : 'rejected', me.username, r.id)];
    if (b.approve) {
      if (await db.prepare('SELECT 1 AS x FROM paid_days WHERE company_id = ? AND employee_id = ? AND work_date BETWEEN ? AND ?')
        .bind(company, r.employee_id, r.from_date, r.to_date).first()) return json({ error: 'Some of these days are already paid' }, 409);
      const e = await db.prepare('SELECT profile FROM employees WHERE id = ?').bind(r.employee_id).first();
      const dates = workdays(r.from_date, r.to_date, JSON.parse(e.profile || '{}').rest_day);
      queries.push(db.prepare(`INSERT INTO attendance (id, company_id, employee_id, work_date, status, updated_at, changed_by)
        SELECT ? || '_' || value, ?, ?, value, 'leave', ?, ? FROM json_each(?) WHERE true
        ON CONFLICT(id) DO UPDATE SET status = 'leave', late_minutes = 0, ot_minutes = 0, undertime_minutes = 0, night_minutes = 0,
        review = '', previous = '', rev = rev + 1`).bind(r.employee_id, company, r.employee_id, new Date().toISOString(), me.username, JSON.stringify(dates)));
    }
    await db.batch(queries);
    await log(db, me, 'leave', r.id, `${r.type} ${r.from_date} to ${r.to_date}: ${b.approve ? 'approved' : cancel ? 'cancelled' : 'rejected'}`);
    return json({ ok: true });
  }
  const employee = staff && b?.employee_id ? b.employee_id : me.employee_id;
  if (staff && !['admin', 'hr'].includes(me.role) && employee !== me.employee_id) return json({ error: 'Only HR or an admin files for others' }, 403);
  const e = await db.prepare('SELECT profile FROM employees WHERE id = ? AND company_id = ?').bind(employee ?? '', company).first();
  const type = (await types(db, company)).find(t => t.name === b?.type);
  if (!e || !type || !day.test(b.from) || !day.test(b.to) || b.from > b.to || b.from.slice(0, 4) !== b.to.slice(0, 4))
    return json({ error: 'Choose an employee, leave type and dates within one year' }, 400);
  const dates = workdays(b.from, b.to, JSON.parse(e.profile || '{}').rest_day);
  const clash = await db.prepare(`SELECT 1 AS x FROM leave_requests WHERE company_id = ? AND employee_id = ? AND status IN ('pending','approved')
    AND from_date <= ? AND to_date >= ?`).bind(company, employee, b.to, b.from).first();
  if (clash) return json({ error: 'There is already leave on those dates' }, 409);
  const used = await db.prepare(`SELECT COALESCE(SUM(days), 0) AS days FROM leave_requests WHERE company_id = ? AND employee_id = ?
    AND type = ? AND status IN ('pending','approved') AND substr(from_date, 1, 4) = ?`).bind(company, employee, type.name, b.from.slice(0, 4)).first();
  if (!dates.length || used.days + dates.length > type.days) return json({ error: `Only ${type.days - used.days} day(s) of ${type.name} left` }, 400);
  await db.prepare(`INSERT INTO leave_requests (id, company_id, employee_id, type, paid, from_date, to_date, days, status, filed_by, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
    .bind(crypto.randomUUID(), company, employee, type.name, type.paid ? 1 : 0, b.from, b.to, dates.length, me.username, new Date().toISOString()).run();
  return json({ ok: true });
}
