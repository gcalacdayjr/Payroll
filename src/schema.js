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
