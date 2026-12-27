export const EDIT_EMPLOYEES = ['admin', 'hr', 'payroll'];
export const EDIT_ATTENDANCE = ['admin', 'hr', 'timekeeper', 'manager'];

export const log = (db, me, action, record, detail) => db.prepare(
  'INSERT INTO audit_log (company_id, at, username, action, record_id, detail) VALUES (?, ?, ?, ?, ?, ?)')
  .bind(me.company_id, new Date().toISOString(), me.username, action, record, detail).run();

export async function companyRoutes(name, req, db, me, json) {
  if (name === 'audit') {
    if (!['admin', 'payroll'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
    return json((await db.prepare('SELECT at, username, action, record_id, detail FROM audit_log WHERE company_id = ? ORDER BY id DESC LIMIT 100')
      .bind(me.company_id).all()).results);
  }
  if (me.role === 'employee') return json({ error: 'Not allowed' }, 403);
  if (req.method === 'GET') return json((await db.prepare('SELECT * FROM org_items WHERE company_id = ? ORDER BY type, name')
    .bind(me.company_id).all()).results);
  if (!EDIT_EMPLOYEES.includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const b = await req.json().catch(() => null);
  if (b?.remove) {
    await db.prepare('DELETE FROM org_items WHERE id = ? AND company_id = ?').bind(b.remove, me.company_id).run();
    await log(db, me, 'setup', b.remove, 'deleted');
    return json({ ok: true });
  }
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (b?.type === 'holiday') b.name = b.date;
  if (!['department', 'cost_center', 'pay_group', 'shift', 'holiday', 'leave'].includes(b?.type) || !b.name?.trim()) return json({ error: 'Enter a type and name' }, 400);
  const scheme = b.scheme === 'custom' ? String(b.custom).replaceAll(' ', '') : b.scheme;
  const starts = String(scheme).split(',').map(Number);
  if (b.type === 'pay_group' && !['day', 'week'].includes(scheme) &&
      !(starts.length <= 2 && starts.every((d, i) => Number.isInteger(d) && d >= 1 && d <= 28 && (!i || d > starts[0]))))
    return json({ error: 'For custom cut-offs, enter one or two start days from 1 to 28, such as 8,23' }, 400);
  if (b.type === 'shift' && !(time.test(b.start) && time.test(b.end) && +b.rest >= 0 && +b.rest <= 240))
    return json({ error: 'Enter the shift start, end and break minutes (0 to 240)' }, 400);
  if (b.type === 'leave' && !(Number.isInteger(+b.days) && +b.days >= 1 && +b.days <= 120))
    return json({ error: 'Enter the days a year, from 1 to 120' }, 400);
  if (b.type === 'holiday' && !(/^\d{4}-\d\d-\d\d$/.test(b.date) && b.title?.trim()))
    return json({ error: 'Enter the holiday date and name' }, 400);
  const details = b.type === 'pay_group' ? scheme : b.type === 'shift' ? `${b.start}-${b.end} ${+b.rest}`
    : b.type === 'leave' ? `${+b.days} ${b.pay === 'unpaid' ? 'unpaid' : 'paid'}`
    : b.type === 'holiday' ? `${b.kind === 'special' ? 'Special non-working day' : 'Regular holiday'}: ${b.title.trim().slice(0, 60)}` : '';
  await db.prepare(`INSERT INTO org_items (id, company_id, type, name, details) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(company_id, type, name) DO UPDATE SET details = excluded.details`)
    .bind(crypto.randomUUID(), me.company_id, b.type, b.name.trim().slice(0, 80), details).run();
  await log(db, me, b.type, b.name.trim(), details);
  return json({ ok: true });
}
