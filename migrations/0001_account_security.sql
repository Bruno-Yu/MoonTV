-- Optional manual migration for an existing production D1 database.
-- NOT required: the app applies the same change at runtime on first request
-- (src/lib/d1.schema.ts). Use it only to migrate ahead of a deploy:
--   npx wrangler d1 execute moontv-db --remote --file=migrations/0001_account_security.sql
-- SQLite has no "ADD COLUMN IF NOT EXISTS": run once; a second run fails on
-- the ALTERs with "duplicate column name", which is harmless.

ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login_at INTEGER;
ALTER TABLE users ADD COLUMN password_changed_at INTEGER;

CREATE TABLE IF NOT EXISTS auth_throttle (
  throttle_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  last_failure_at INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS schema_meta (
  meta_key TEXT PRIMARY KEY,
  meta_value TEXT NOT NULL
);

-- Roles and bans are copied from admin_config JSON by the app on first run
-- (schema_meta 'users_role_backfill_v1'); doing it in SQL:
UPDATE users SET
  role = COALESCE((
    SELECT CASE json_extract(u.value, '$.role') WHEN 'admin' THEN 'admin' ELSE 'user' END
    FROM admin_config, json_each(admin_config.config_json, '$.UserConfig.Users') AS u
    WHERE admin_config.id = 1 AND json_extract(u.value, '$.username') = users.username
  ), 'user'),
  disabled = COALESCE((
    SELECT CASE WHEN json_extract(u.value, '$.banned') THEN 1 ELSE 0 END
    FROM admin_config, json_each(admin_config.config_json, '$.UserConfig.Users') AS u
    WHERE admin_config.id = 1 AND json_extract(u.value, '$.username') = users.username
  ), 0)
WHERE NOT EXISTS (
  -- run the backfill only once, like the app does (it would otherwise undo
  -- role and ban changes made after the first run)
  SELECT 1 FROM schema_meta WHERE meta_key = 'users_role_backfill_v1'
);
INSERT OR IGNORE INTO schema_meta (meta_key, meta_value)
  VALUES ('users_role_backfill_v1', CAST(strftime('%s','now') AS TEXT) || '000');
