-- Optional manual migration (the app creates this at runtime on first use,
-- src/lib/d1.schema.ts). Idempotent: safe to run more than once.
--   npx wrangler d1 execute moontv-db --remote --file=migrations/0003_account_hardening.sql
-- The session secret row itself is created by the app (INSERT OR IGNORE).

CREATE TABLE IF NOT EXISTS server_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
