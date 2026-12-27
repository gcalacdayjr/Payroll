// What still stands between a pay group's period and released payslips.
export async function workflowRoutes(req, db, me, json) {
  if (!['admin', 'hr', 'payroll', 'approver'].includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const q = new URL(req.url).searchParams, group = q.get('group') ?? '', from = q.get('from') ?? '', to = q.get('to') ?? '';
  const rows = async (sql, ...args) => (await db.prepare(sql).bind(me.company_id, ...args).all()).results;
  const active = (await rows('SELECT id, pay_type, profile FROM employees WHERE company_id = ? AND active = 1'))
    .map(e => ({ ...e, group: JSON.parse(e.profile || '{}').pay_group }));
  const members = new Set(active.filter(e => e.group === group).map(e => e.id));
  const attendance = await rows('SELECT employee_id, review FROM attendance WHERE company_id = ? AND work_date BETWEEN ? AND ?', from, to);
  const leave = await rows("SELECT employee_id FROM leave_requests WHERE company_id = ? AND status = 'pending' AND from_date <= ? AND to_date >= ?", to, from);
  const [run] = await rows('SELECT id, approved_by FROM pay_runs WHERE company_id = ? AND voided = 0 AND pay_group = ? AND from_date <= ? AND to_date >= ? ORDER BY at DESC LIMIT 1', group, to, from);
  const recorded = new Set(attendance.map(a => a.employee_id));
  return json({
    members: members.size,
    unassigned: active.filter(e => !e.group).length,
    // Daily and hourly pay depends on attendance.
    missing: active.filter(e => e.group === group && e.pay_type !== 'monthly' && !recorded.has(e.id)).length,
    reviews: attendance.filter(a => a.review === 'pending' && members.has(a.employee_id)).length,
    leave: leave.filter(l => members.has(l.employee_id)).length,
    run: run ? { id: run.id, approved: !!run.approved_by } : null
  });
}
