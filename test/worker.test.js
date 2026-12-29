import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// Minimal stand-in for D1, backed by in-memory SQLite.
const sql = new DatabaseSync(':memory:');
const stmt = (q, args = []) => ({
  bind: (...a) => stmt(q, a),
  all: async () => ({ results: sql.prepare(q).all(...args) }),
  first: async () => sql.prepare(q).get(...args) ?? null,
  run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...args).changes) } })
});
const env = { ACCESS_KEY: 'test-key', DB: {
  prepare: q => stmt(q),
  batch: async list => { for (const s of list) await s.run(); }
} };

const post = (path, body, token) => worker.fetch(new Request('https://x/api/' + path, {
  method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(body) }), env);
const proof = 'a'.repeat(64);
await post('setup', { key: 'test-key', username: 'boss', proof });
const admin = (await (await post('login', { username: 'boss', proof })).json()).token;
const put = (body, key = admin) => worker.fetch(new Request('https://x/api/employees', {
  method: 'PUT', headers: { Authorization: 'Bearer ' + key }, body: JSON.stringify(body)
}), env);
const emp = { id: 'a', employee_no: '001', name: 'Test Person', pay_type: 'daily',
  rate_centavos: 50000, active: 1, base_rev: 0 };

test('rejects a wrong key', async () => {
  assert.equal((await put(emp, 'nope')).status, 401);
});
test('saves once, even if uploaded twice', async () => {
  assert.equal((await (await put(emp)).json()).rev, 1);
  assert.equal((await (await put(emp)).json()).rev, 1);
});
test('flags a conflicting edit', async () => {
  assert.equal((await put({ ...emp, rate_centavos: 60000, base_rev: 1 })).status, 200);
  assert.equal((await put({ ...emp, rate_centavos: 70000, base_rev: 1 })).status, 409);
});
test('rejects a fractional centavo rate', async () => {
  assert.equal((await put({ ...emp, rate_centavos: 1.5 })).status, 400);
});
test('saves attendance and rejects a mismatched id', async () => {
  const send = body => worker.fetch(new Request('https://x/api/attendance', {
    method: 'PUT', headers: { Authorization: 'Bearer ' + admin }, body: JSON.stringify(body) }), env);
  const rec = { id: 'a_2026-12-25', employee_id: 'a', work_date: '2026-12-25', status: 'present',
    late_minutes: 5, ot_minutes: 60, base_rev: 0 };
  assert.equal((await send(rec)).status, 200);
  assert.equal((await send({ ...rec, id: 'wrong' })).status, 400);
});
test('keeps the 201 profile when an older app omits it', async () => {
  const profile = JSON.stringify({ position: 'Clerk' });
  const base = { ...emp, id: 'b' };
  await put({ ...base, profile });
  const saved = await (await put({ ...base, rate_centavos: 55000, base_rev: 1 })).json();
  assert.equal(saved.profile, profile);
});
test('an employee account sees only itself and cannot write', async () => {
  await post('users', { username: 'staff', proof, role: 'employee', employee_id: 'b', active: true }, admin);
  const { token } = await (await post('login', { username: 'staff', proof })).json();
  const res = await worker.fetch(new Request('https://x/api/employees', { headers: { Authorization: 'Bearer ' + token } }), env);
  assert.deepEqual((await res.json()).map(e => e.id), ['b']);
  assert.equal((await put(emp, token)).status, 403);
});
test('HR cannot create an admin', async () => {
  await post('users', { username: 'hr1', proof, role: 'hr', active: true }, admin);
  const { token } = await (await post('login', { username: 'hr1', proof })).json();
  assert.equal((await post('users', { username: 'evil', proof, role: 'admin', active: true }, token)).status, 403);
});
test('changing a password needs the current one', async () => {
  const next = 'b'.repeat(64);
  assert.equal((await post('password', { proof: next, next }, admin)).status, 403);
  assert.equal((await post('password', { proof, next }, admin)).status, 200);
  assert.equal((await post('login', { username: 'boss', proof: next })).status, 200);
});
test('companies cannot see or change each other', async () => {
  const p = 'c'.repeat(64);
  await post('setup', { key: 'test-key', username: 'other', proof: p, company: 'Other Co' });
  const { token } = await (await post('login', { username: 'other', proof: p })).json();
  const get = path => worker.fetch(new Request('https://x/api/' + path, { headers: { Authorization: 'Bearer ' + token } }), env);
  assert.deepEqual(await (await get('employees')).json(), []);
  assert.deepEqual(await (await get('attendance')).json(), []);
  assert.equal((await put({ ...emp, rate_centavos: 1 }, token)).status, 403);
  assert.equal((await post('users', { username: 'staff', proof: p, role: 'hr', active: true }, token)).status, 409);
  assert.equal((await post('users', { username: 'spy', proof: p, role: 'employee', employee_id: 'a', active: true }, token)).status, 400);
});
test('mail moves to the next script only when the limit is reached', async () => {
  const realFetch = globalThis.fetch, used = [];
  globalThis.fetch = async url => { used.push(url); return Response.json(url.includes('ONE') ? { ok: false, quota: true } : { ok: true }); };
  for (const [label, id] of [['mail1', 'ONE'], ['mail2', 'TWO']])
    assert.equal((await post('scripts', { kind: 'mail', label, secret: 's'.repeat(30), url: `https://script.google.com/macros/s/${id}/exec` }, admin)).status, 200);
  assert.equal((await (await post('mail-test', { to: 'a@b.co' }, admin)).json()).used, 'mail2');
  assert.equal(used.length, 2);
  // mail1 is now marked full, so the next send goes straight to mail2.
  await post('mail-test', { to: 'a@b.co' }, admin);
  assert.equal(used.length, 3);
  assert.equal((await post('scripts', { kind: 'mail', label: 'x', secret: 's'.repeat(30), url: 'https://example.com/exec' }, admin)).status, 400);
  globalThis.fetch = realFetch;
});
test('a paid day cannot be paid again or edited', async () => {
  await post('org', { type: 'pay_group', name: 'A', scheme: '1,16' }, admin);
  await put({ id: 'p', employee_no: '9', name: 'Paid Person', pay_type: 'monthly', rate_centavos: 100, active: 1,
    profile: JSON.stringify({ pay_group: 'A' }), base_rev: 0 });
  const run = async body => (await post('payruns', { group: 'A', from: '2026-01-01', to: '2026-01-15', ...body }, admin));
  assert.equal((await (await run({})).json()).days, 15);
  assert.equal((await run({})).status, 400);
  // An overlapping 11-25 period pays only the days not yet paid.
  assert.equal((await (await run({ from: '2026-01-11', to: '2026-01-25' })).json()).days, 10);
  const res = await worker.fetch(new Request('https://x/api/attendance', { method: 'PUT', headers: { Authorization: 'Bearer ' + admin },
    body: JSON.stringify({ id: 'p_2026-01-02', employee_id: 'p', work_date: '2026-01-02', status: 'absent', late_minutes: 0, ot_minutes: 0 }) }), env);
  assert.equal(res.status, 423);
});
test('computes late, undertime, overtime and night minutes', async () => {
  const { readFileSync } = await import('node:fs');
  const compute = new Function(readFileSync(new URL('../public/time.js', import.meta.url), 'utf8') + 'return computeTimes;')();
  const day = { start: '08:00', end: '17:00', rest: 60 };
  assert.deepEqual(compute('08:10', '18:30', day), { late_minutes: 10, undertime_minutes: 0, ot_minutes: 90, night_minutes: 0 });
  assert.equal(compute('08:00', '16:00', day).undertime_minutes, 60);
  assert.deepEqual(compute('22:00', '06:00', { start: '22:00', end: '06:00', rest: 60 }),
    { late_minutes: 0, undertime_minutes: 0, ot_minutes: 0, night_minutes: 480 });
});
test('overtime needs a second person to approve', async () => {
  await put({ id: 'o', employee_no: '10', name: 'OT Person', pay_type: 'daily', rate_centavos: 100, active: 1, base_rev: 0 });
  const send = (path, method, body, token = admin) => worker.fetch(new Request('https://x/api/' + path, {
    method, headers: { Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) }), env);
  const saved = await (await send('attendance', 'PUT', { id: 'o_2026-01-20', employee_id: 'o', work_date: '2026-01-20',
    status: 'present', late_minutes: 0, ot_minutes: 120, base_rev: 0 })).json();
  assert.equal(saved.review, 'pending');
  const decide = token => send('approvals', 'POST', { id: saved.id, rev: saved.rev, approve: false }, token);
  await post('users', { username: 'boss2', proof, role: 'approver', active: true }, admin);
  assert.equal((await decide(admin)).status, 403);
  const { token } = await (await post('login', { username: 'boss2', proof })).json();
  assert.equal((await decide(token)).status, 200);
  const rows = await (await send('attendance', 'GET')).json();
  assert.equal(rows.find(r => r.id === saved.id)?.ot_minutes ?? 0, 0);
});
test('leave is limited by balance and marks attendance when approved', async () => {
  await put({ id: 'l', employee_no: '11', name: 'Leave Person', pay_type: 'daily', rate_centavos: 100, active: 1, base_rev: 0 });
  const file = (from, to) => post('leave', { employee_id: 'l', type: 'Service incentive leave', from, to }, admin);
  assert.equal((await file('2027-03-01', '2027-03-10')).status, 400);
  assert.equal((await file('2027-03-01', '2027-03-02')).status, 200);
  const id = sql.prepare("SELECT id FROM leave_requests").get().id;
  const { token } = await (await post('login', { username: 'boss', proof: 'b'.repeat(64) })).json();
  const other = await (await post('login', { username: 'boss2', proof })).json();
  assert.equal((await post('leave', { decide: id, approve: true }, token)).status, 403);
  assert.equal((await post('leave', { decide: id, approve: true }, other.token)).status, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM attendance WHERE employee_id = 'l' AND status = 'leave'").get().n, 2);
});
test('computes contributions, tax and premiums', async () => {
  const { contributions, withholding, payslip } = await import('../src/compute.js');
  assert.deepEqual(contributions(2500000).sss, [125000, 253000]);
  assert.deepEqual(contributions(2500000).philhealth, [62500, 62500]);
  assert.deepEqual(contributions(2500000).pagibig, [20000, 20000]);
  assert.equal(withholding(2000000, 'semi'), 160410);
  assert.equal(withholding(1000000, 'semi'), 0);
  const slip = payslip({ employee: { pay_type: 'daily', rate_centavos: 80000 }, profile: {}, days: ['2027-04-09', '2027-04-12'],
    records: new Map([['2027-04-12', { status: 'present', ot_minutes: 60, late_minutes: 0 }]]), paidLeave: new Set(),
    holiday: d => d === '2027-04-09' ? 'regular' : '', freq: 'semi', share: 2 / 15 });
  assert.equal(slip.basic, 160000);
  assert.equal(slip.overtime, 12500);
});
test('a finalized run gives each employee only their own payslip', async () => {
  await put({ id: 'q', employee_no: '12', name: 'Slip Person', pay_type: 'monthly', rate_centavos: 2500000, active: 1,
    profile: JSON.stringify({ pay_group: 'B' }), base_rev: 0 });
  await post('org', { type: 'pay_group', name: 'B', scheme: '1,16' }, admin);
  assert.equal((await post('payruns', { group: 'B', from: '2026-02-01', to: '2026-02-15' }, admin)).status, 200);
  const runId = sql.prepare("SELECT id FROM pay_runs WHERE pay_group = 'B'").get().id;
  const approver = await (await post('login', { username: 'boss2', proof })).json();
  assert.equal((await post('payruns', { approve: runId }, approver.token)).status, 200);
  await post('users', { username: 'slipper', proof, role: 'employee', employee_id: 'q', active: true }, admin);
  const { token } = await (await post('login', { username: 'slipper', proof })).json();
  const res = await worker.fetch(new Request('https://x/api/payslips', { headers: { Authorization: 'Bearer ' + token } }), env);
  const slips = await res.json();
  assert.equal(slips.length, 1);
  assert.equal(slips[0].gross, 1250000);
  assert.ok(slips[0].net < slips[0].gross);
});
test('loans are deducted, tracked and never exceed the balance', async () => {
  await post('items', { employee_id: 'q', kind: 'loan', name: 'Advance', amount: 1000, principal: 1500 }, admin);
  const run = async (from, to) => (await post('payruns', { group: 'B', from, to }, admin)).status;
  assert.equal(await run('2026-03-01', '2026-03-15'), 200);
  assert.equal(await run('2026-03-16', '2026-03-31'), 200);
  assert.deepEqual(sql.prepare('SELECT amount FROM loan_payments ORDER BY amount DESC').all().map(r => r.amount), [100000, 50000]);
});
test('13th month is basic earned over 12 and cannot be created twice', async () => {
  const res = await worker.fetch(new Request('https://x/api/thirteenth?year=2026', { headers: { Authorization: 'Bearer ' + admin } }), env);
  const q = (await res.json()).find(r => r.id === 'q');
  assert.equal(q.amount, Math.round(q.basic / 12));
  assert.equal((await post('thirteenth', { year: 2026 }, admin)).status, 200);
  assert.equal((await post('thirteenth', { year: 2026 }, admin)).status, 400);
});
test('reports total approved pay only', async () => {
  const get = q => worker.fetch(new Request('https://x/api/reports?' + q, { headers: { Authorization: 'Bearer ' + admin } }), env);
  const rows = await (await get('month=2026-02')).json();
  assert.equal(rows.find(r => r.name === 'Slip Person').gross, 1250000);
  assert.equal((await (await get('month=2026-03')).json()).length, 0); // still drafts
  assert.equal((await get('month=x')).status, 400);
});
test('only admin or payroll upload Form 2316; the employee can list it', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: true, id: 'drive1' });
  await post('scripts', { kind: 'storage', label: 'files', secret: 's'.repeat(30), url: 'https://script.google.com/macros/s/AAA/exec' }, admin);
  const body = { employee_id: 'q', kind: '2316', name: 'Form-2316-2026.pdf', mime: 'application/pdf', data: 'AAAA' };
  const login = async u => (await (await post('login', { username: u, proof })).json()).token;
  assert.equal((await post('files', body, await login('hr1'))).status, 403);
  assert.equal((await post('files', body, admin)).status, 200);
  const list = async token => (await worker.fetch(new Request('https://x/api/files?employee_id=q', { headers: { Authorization: 'Bearer ' + token } }), env)).json();
  assert.equal((await list(await login('slipper'))).length, 1);
  assert.equal((await list(await login('hr1'))).length, 0);
  globalThis.fetch = realFetch;
});
test('managers see their department; setup items can be deleted', async () => {
  const get = async (path, token) => (await worker.fetch(new Request('https://x/api/' + path, { headers: { Authorization: 'Bearer ' + token } }), env)).json();
  await put({ id: 'm', employee_no: '13', name: 'Manager', pay_type: 'daily', rate_centavos: 100, active: 1, profile: JSON.stringify({ department: 'Ops' }), base_rev: 0 });
  await post('users', { username: 'mgr', proof, role: 'manager', employee_id: 'm', active: true }, admin);
  const { token } = await (await post('login', { username: 'mgr', proof })).json();
  assert.deepEqual((await get('employees', token)).map(e => e.id), ['m']);
  const item = (await get('org', admin))[0];
  await post('org', { remove: item.id }, admin);
  assert.ok(!(await get('org', admin)).some(o => o.id === item.id));
});
test('final pay worksheet and backup', async () => {
  const get = async path => worker.fetch(new Request('https://x/api/' + path, { headers: { Authorization: 'Bearer ' + admin } }), env);
  const f = await (await get('finalpay?employee_id=q')).json();
  assert.equal(f.total, f.thirteenth + f.leavePay - f.loans - f.taxAdjust);
  const backup = await (await get('backup')).text();
  assert.ok(!backup.includes('secret') && !backup.includes('"hash"'));
  const { annualTax } = await import('../src/compute.js');
  assert.equal(annualTax(50000000), 4250000);
});
test('the payroll checklist reports what is left to do', async () => {
  const res = await worker.fetch(new Request('https://x/api/workflow?group=B&from=2026-02-01&to=2026-02-15', { headers: { Authorization: 'Bearer ' + admin } }), env);
  const s = await res.json();
  assert.equal(s.members, 1);
  assert.equal(s.run.approved, true);
});
test('monthly pay is Monday to Friday, less absences', async () => {
  const { payslip } = await import('../src/compute.js');
  // Feb 1-7 2027: five weekdays and a weekend. One weekday absent, plus an 'absent' on Saturday that must not count.
  const slip = payslip({ employee: { pay_type: 'monthly', rate_centavos: 2610000 }, profile: {},
    days: ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07'],
    records: new Map([['2027-02-02', { status: 'absent' }], ['2027-02-06', { status: 'absent' }]]), paidLeave: new Set(),
    holiday: () => '', freq: 'semi', share: 1 });
  assert.deepEqual([slip.workdays, slip.absent, slip.unrecorded], [5, 1, 4]);
  assert.equal(slip.absences, 120000); // 26,100 x 12 / 261
  assert.equal(slip.basic - slip.absences, 1185000);
});
