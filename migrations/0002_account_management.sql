-- Optional manual migration (the app creates these at runtime on first use,
-- src/lib/d1.schema.ts). Idempotent: safe to run more than once.
--   npx wrangler d1 execute moontv-db --remote --file=migrations/0002_account_management.sql

CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  used_at INTEGER,
  used_by TEXT,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS login_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  at INTEGER NOT NULL,
  success INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS login_events_at ON login_events (at);
CREATE INDEX IF NOT EXISTS login_events_user_at ON login_events (username, at);
