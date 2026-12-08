-- MoonTV D1 schema
-- Run via: wrangler d1 execute moontv-db --file=schema.sql
-- All CREATE statements are idempotent (IF NOT EXISTS)
--
-- This is the shape of a fresh database. Existing databases are upgraded at
-- runtime by src/lib/d1.schema.ts (ADD COLUMN when missing, one-off
-- backfills recorded in schema_meta), so deploying needs no manual step.
-- To apply by hand instead: migrations/0001_account_security.sql.

-- password_hash: 'pbkdf2-sha256$<iterations>$<salt>$<hash>' (legacy rows:
--   64 hex chars, upgraded on the user's next login)
-- role/disabled: source of truth since 2026-12 (admin_config keeps a copy)
-- session_version: bumped to revoke every cookie of the user
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  disabled INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 0,
  last_login_at INTEGER,
  password_changed_at INTEGER
);

CREATE TABLE IF NOT EXISTS play_records (
  rec_key TEXT NOT NULL,
  username TEXT NOT NULL,
  title TEXT NOT NULL,
  source_name TEXT NOT NULL,
  cover TEXT NOT NULL DEFAULT '',
  episode_index INTEGER NOT NULL DEFAULT 0,
  total_episodes INTEGER NOT NULL DEFAULT 0,
  play_time REAL NOT NULL DEFAULT 0,
  total_time REAL NOT NULL DEFAULT 0,
  save_time INTEGER NOT NULL,
  PRIMARY KEY (username, rec_key)
);

CREATE TABLE IF NOT EXISTS favorites (
  fav_key TEXT NOT NULL,
  username TEXT NOT NULL,
  title TEXT NOT NULL,
  source_name TEXT NOT NULL,
  cover TEXT NOT NULL DEFAULT '',
  total_episodes INTEGER NOT NULL DEFAULT 0,
  save_time INTEGER NOT NULL,
  PRIMARY KEY (username, fav_key)
);

CREATE TABLE IF NOT EXISTS search_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  keyword TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL
);


-- Failed-login counters per 'user:<name>' and 'ip:<address>'
CREATE TABLE IF NOT EXISTS auth_throttle (
  throttle_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  last_failure_at INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0
);

-- Markers for one-off runtime data migrations
CREATE TABLE IF NOT EXISTS schema_meta (
  meta_key TEXT PRIMARY KEY,
  meta_value TEXT NOT NULL
);
