import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// Minimal stand-in for D1, backed by in-memory SQLite.
const sql = new DatabaseSync(':memory:');
for (const f of ['0001_employees', '0002_attendance'])
  sql.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), 'utf8'));
const stmt = (q, args = []) => ({
  bind: (...a) => stmt(q, a),
  all: async () => ({ results: sql.prepare(q).all(...args) }),
  first: async () => sql.prepare(q).get(...args) ?? null,
  run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...args).changes) } })
});
const env = { ACCESS_KEY: 'test-key', DB: { prepare: q => stmt(q) } };

const put = (body, key = 'test-key') => worker.fetch(new Request('https://x/api/employees', {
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
    method: 'PUT', headers: { Authorization: 'Bearer test-key' }, body: JSON.stringify(body) }), env);
  const rec = { id: 'a_2026-12-25', employee_id: 'a', work_date: '2026-12-25', status: 'present',
    late_minutes: 5, ot_minutes: 60, base_rev: 0 };
  assert.equal((await send(rec)).status, 200);
  assert.equal((await send({ ...rec, id: 'wrong' })).status, 400);
});
