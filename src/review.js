// Maker-checker: overtime and changes to past attendance wait for a second person.
import { log } from './company.js';

const KEYS = ['status', 'late_minutes', 'ot_minutes', 'time_in', 'time_out', 'undertime_minutes', 'night_minutes'];
const pick = r => Object.fromEntries(KEYS.map(k => [k, r[k]]));
const manilaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

// Call after a saved attendance write. `old` is the row before it, `saved` the row after.
export async function markReview(db, me, old, saved) {
  // While a change is pending, keep comparing with the last accepted values.
  const base = old?.review === 'pending' ? JSON.parse(old.previous || 'null') : old && pick(old);
  const changed = !base || KEYS.some(k => base[k] !== saved[k]);
  const overtime = saved.ot_minutes > 0 && saved.ot_minutes !== base?.ot_minutes;
  const pending = changed && (overtime || (!!base && saved.work_date < manilaToday()));
  await db.prepare('UPDATE attendance SET review = ?, changed_by = ?, previous = ? WHERE id = ? AND company_id = ?')
    .bind(pending ? 'pending' : '', me.username, pending && base ? JSON.stringify(base) : '', saved.id, me.company_id).run();
  return { ...saved, review: pending ? 'pending' : '' };
}

export async function approvalRoutes(req, db, me, json) {
  if (!['admin', 'approver'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id;
  if (req.method === 'GET') return json((await db.prepare(`SELECT a.id, a.work_date, a.status, a.late_minutes, a.ot_minutes,
    a.time_in, a.time_out, a.previous, a.changed_by, a.rev, e.name FROM attendance a JOIN employees e ON e.id = a.employee_id
    WHERE a.company_id = ? AND a.review = 'pending' ORDER BY a.work_date LIMIT 100`).bind(company).all()).results);
  const b = await req.json().catch(() => null);
  const row = await db.prepare("SELECT * FROM attendance WHERE id = ? AND company_id = ? AND review = 'pending'").bind(b?.id ?? '', company).first();
  if (!row || row.rev !== b.rev) return json({ error: 'This entry changed. Reload the list' }, 409);
  // Nobody approves their own entry, unless the company has no one else who can.
  if (row.changed_by === me.username && await db.prepare(
    "SELECT 1 AS x FROM users WHERE company_id = ? AND active = 1 AND role IN ('admin','approver') AND username != ?").bind(company, me.username).first())
    return json({ error: 'Another admin or approver must review your own entry' }, 403);
  // Rejecting restores the earlier values; a new entry keeps its attendance but loses the overtime.
  const values = b.approve ? pick(row) : row.previous ? JSON.parse(row.previous) : { ...pick(row), ot_minutes: 0 };
  await db.prepare(`UPDATE attendance SET ${KEYS.map(k => k + ' = ?').join(', ')}, review = ?, previous = '', rev = rev + 1
    WHERE id = ? AND company_id = ?`).bind(...KEYS.map(k => values[k]), b.approve ? 'approved' : 'rejected', row.id, company).run();
  await log(db, me, b.approve ? 'approved' : 'rejected', row.id, `${row.work_date}, entered by ${row.changed_by}`);
  return json({ ok: true });
}
