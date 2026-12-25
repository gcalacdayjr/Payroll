CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  employee_no TEXT NOT NULL,
  name TEXT NOT NULL,
  pay_type TEXT NOT NULL CHECK (pay_type IN ('monthly','daily','hourly')),
  rate_centavos INTEGER NOT NULL CHECK (rate_centavos >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
