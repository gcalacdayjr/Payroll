// Database changes. Only append new entries; never edit or reorder released ones.
export const MIGRATIONS = [
  [
    `CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  employee_no TEXT NOT NULL,
  name TEXT NOT NULL,
  pay_type TEXT NOT NULL CHECK (pay_type IN ('monthly','daily','hourly')),
  rate_centavos INTEGER NOT NULL CHECK (rate_centavos >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
)`
  ],
  [
    `CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','leave','restday')),
  late_minutes INTEGER NOT NULL DEFAULT 0,
  ot_minutes INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS attendance_date ON attendance (work_date)`
  ],
  [
    `ALTER TABLE employees ADD COLUMN profile TEXT NOT NULL DEFAULT '{}'`
  ],
  [
    `CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','hr','employee')), employee_id TEXT,
      active INTEGER NOT NULL DEFAULT 1, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL)`
  ],
  [
    `CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY, name TEXT NOT NULL)`,
    `INSERT OR IGNORE INTO companies (id, name) VALUES ('c1', 'My Company')`,
    `ALTER TABLE employees ADD COLUMN company_id TEXT NOT NULL DEFAULT 'c1'`,
    `ALTER TABLE attendance ADD COLUMN company_id TEXT NOT NULL DEFAULT 'c1'`,
    `CREATE TABLE users_new (username TEXT PRIMARY KEY, hash TEXT NOT NULL, role TEXT NOT NULL, employee_id TEXT,
      active INTEGER NOT NULL DEFAULT 1, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
      company_id TEXT NOT NULL DEFAULT 'c1')`,
    `INSERT INTO users_new (username, hash, role, employee_id, active, fails, locked_until)
      SELECT username, hash, role, employee_id, active, fails, locked_until FROM users`,
    `DROP TABLE users`,
    `ALTER TABLE users_new RENAME TO users`,
    `CREATE TABLE org_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '', UNIQUE (company_id, type, name))`,
    `CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT NOT NULL, at TEXT NOT NULL,
      username TEXT NOT NULL, action TEXT NOT NULL, record_id TEXT, detail TEXT)`,
    `CREATE INDEX audit_company ON audit_log (company_id, id)`
  ],
  [
    `CREATE TABLE gas_scripts (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
      url TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, UNIQUE (company_id, kind, label))`,
    `CREATE TABLE files (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, employee_id TEXT NOT NULL, kind TEXT NOT NULL,
      name TEXT NOT NULL, mime TEXT NOT NULL, script_id TEXT NOT NULL, drive_id TEXT NOT NULL, at TEXT NOT NULL)`
  ],
  [
    `ALTER TABLE gas_scripts ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'`,
    `ALTER TABLE gas_scripts ADD COLUMN sent INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE gas_scripts ADD COLUMN window_start INTEGER NOT NULL DEFAULT 0`
  ],
  [
    `CREATE TABLE pay_runs (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, pay_group TEXT NOT NULL, from_date TEXT NOT NULL,
      to_date TEXT NOT NULL, at TEXT NOT NULL, username TEXT NOT NULL, voided INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE paid_days (company_id TEXT NOT NULL, employee_id TEXT NOT NULL, work_date TEXT NOT NULL, run_id TEXT NOT NULL,
      PRIMARY KEY (company_id, employee_id, work_date))`
  ],
  [
    `ALTER TABLE attendance ADD COLUMN time_in TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE attendance ADD COLUMN time_out TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE attendance ADD COLUMN undertime_minutes INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attendance ADD COLUMN night_minutes INTEGER NOT NULL DEFAULT 0`
  ],
  [
    `ALTER TABLE attendance ADD COLUMN review TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE attendance ADD COLUMN changed_by TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE attendance ADD COLUMN previous TEXT NOT NULL DEFAULT ''`
  ],
  [
    `CREATE TABLE leave_requests (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, employee_id TEXT NOT NULL, type TEXT NOT NULL,
      paid INTEGER NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, days INTEGER NOT NULL, status TEXT NOT NULL,
      filed_by TEXT NOT NULL, decided_by TEXT NOT NULL DEFAULT '', at TEXT NOT NULL)`
  ],
  [
    `CREATE TABLE payslips (run_id TEXT NOT NULL, company_id TEXT NOT NULL, employee_id TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (run_id, employee_id))`
  ],
  [
    `CREATE TABLE pay_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, employee_id TEXT NOT NULL, kind TEXT NOT NULL,
      name TEXT NOT NULL, amount INTEGER NOT NULL, principal INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE loan_payments (run_id TEXT NOT NULL, item_id TEXT NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (run_id, item_id))`
  ],
  [
    `ALTER TABLE pay_runs ADD COLUMN approved_by TEXT NOT NULL DEFAULT ''`,
    `UPDATE pay_runs SET approved_by = username`
  ],
  [
    `CREATE TABLE thirteenth (company_id TEXT NOT NULL, employee_id TEXT NOT NULL, year TEXT NOT NULL, run_id TEXT NOT NULL,
      PRIMARY KEY (company_id, employee_id, year))`
  ]
];

let ready;
// Applies pending changes once per Worker instance. Each entry runs as one transaction.
export function ensureSchema(db) {
  return ready ??= (async () => {
    await db.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY)').run();
    const { results } = await db.prepare('SELECT id FROM schema_migrations').all();
    const done = new Set(results.map(r => r.id));
    for (const [i, queries] of MIGRATIONS.entries()) {
      if (done.has(i + 1)) continue;
      await db.batch([...queries.map(q => db.prepare(q)),
        db.prepare('INSERT OR IGNORE INTO schema_migrations (id) VALUES (?)').bind(i + 1)]);
    }
  })().catch(err => { ready = undefined; throw err; });
}
