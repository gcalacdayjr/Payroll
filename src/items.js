import { log, EDIT_EMPLOYEES } from './company.js';

// Recurring allowances and deductions per pay run, and loans with a balance.
export async function itemRoutes(req, db, me, json) {
  if (!EDIT_EMPLOYEES.includes(me.role)) return json({ error: 'Not allowed' }, 403);
  const company = me.company_id;
  if (req.method === 'GET') return json((await db.prepare(`SELECT i.*, e.name AS employee,
    i.principal - COALESCE((SELECT SUM(amount) FROM loan_payments WHERE item_id = i.id), 0) AS balance
    FROM pay_items i JOIN employees e ON e.id = i.employee_id WHERE i.company_id = ? AND i.active = 1 ORDER BY e.name`).bind(company).all()).results);
  const b = await req.json().catch(() => null);
  if (b?.remove) {
    await db.prepare('UPDATE pay_items SET active = 0 WHERE id = ? AND company_id = ?').bind(b.remove, company).run();
    await log(db, me, 'pay item', b.remove, 'removed');
    return json({ ok: true });
  }
  const amount = Math.round(Number(b?.amount) * 100), principal = b?.kind === 'loan' ? Math.round(Number(b.principal) * 100) : 0;
  if (!['allowance', 'taxable allowance', 'deduction', 'loan'].includes(b?.kind) || !b.name?.trim() || !(amount > 0) || (b.kind === 'loan' && !(principal > 0)))
    return json({ error: 'Enter the type, name, amount and, for a loan, the total' }, 400);
  if (!await db.prepare('SELECT 1 AS x FROM employees WHERE id = ? AND company_id = ?').bind(b.employee_id ?? '', company).first())
    return json({ error: 'Choose an employee' }, 400);
  await db.prepare('INSERT INTO pay_items (id, company_id, employee_id, kind, name, amount, principal) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), company, b.employee_id, b.kind, b.name.trim().slice(0, 60), amount, principal).run();
  await log(db, me, 'pay item', b.employee_id, `${b.kind}: ${b.name} ${amount / 100}`);
  return json({ ok: true });
}

// Adds an employee's items to a computed payslip. Allowances follow the share of the period paid.
export function applyItems(slip, items, share, withholding) {
  if (!slip) return slip;
  const extra = { allowance: 0, 'taxable allowance': 0 };
  for (const i of items) if (i.kind in extra) extra[i.kind] += Math.round(i.amount * share);
  slip.allowances = extra.allowance + extra['taxable allowance'];
  slip.gross += slip.allowances;
  slip.net += slip.allowances;
  if (extra['taxable allowance'] && slip.deductions.tax !== undefined) {
    slip.taxable += extra['taxable allowance'];
    const tax = withholding(slip.taxable);
    slip.net -= tax - slip.deductions.tax;
    slip.deductions.tax = tax;
  }
  slip.loans = [];
  for (const i of items) {
    if (i.kind !== 'loan' && i.kind !== 'deduction') continue;
    // Never deduct more than the pay, or more than is left on a loan.
    const amount = Math.max(0, Math.min(i.amount, slip.net, i.kind === 'loan' ? i.balance : i.amount));
    if (!amount) continue;
    slip.net -= amount;
    slip.loans.push({ id: i.id, kind: i.kind, name: i.name, amount });
  }
  return slip;
}
