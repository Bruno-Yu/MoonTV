/* eslint-disable no-console, @typescript-eslint/no-explicit-any */
/**
 * D1 schema and idempotent runtime migrations.
 *
 * Production already has rows, so every change here must be safe to run any
 * number of times, from several isolates at once:
 *  - CREATE TABLE/INDEX IF NOT EXISTS
 *  - ADD COLUMN only when PRAGMA table_info says it is missing; a concurrent
 *    isolate winning the race ("duplicate column name") is ignored
 *  - one-off data backfills guarded by a row in schema_meta
 * schema.sql mirrors the final shape for fresh databases.
 */

import { getRequestContext } from '@cloudflare/next-on-pages';

// Schema work runs once per isolate. A boolean, not a shared Promise: in
// Workers an I/O promise started by one request must not be awaited by
// another (it can hang that request). Concurrent first requests may both
// migrate, which is safe because every step is idempotent.
let schemaReady = false;

/** The D1 binding, or null outside a Cloudflare request / without binding. */
export function getD1(): any | null {
  try {
    const ctx = getRequestContext();
    const db = (ctx.env as any).moontv_db ?? null;
    if (!db) {
      console.error(
        '[D1] moontv_db binding is missing. ' +
          'Go to Cloudflare Pages Dashboard → your project → Settings → ' +
          'Functions → D1 database bindings → Add binding: ' +
          'Variable name = moontv_db, Database = moontv-db'
      );
    }
    return db;
  } catch (err) {
    console.error('[D1] getRequestContext() failed:', err);
    return null;
  }
}

const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS play_records (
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
  )`,
  `CREATE TABLE IF NOT EXISTS favorites (
    fav_key TEXT NOT NULL,
    username TEXT NOT NULL,
    title TEXT NOT NULL,
    source_name TEXT NOT NULL,
    cover TEXT NOT NULL DEFAULT '',
    total_episodes INTEGER NOT NULL DEFAULT 0,
    save_time INTEGER NOT NULL,
    PRIMARY KEY (username, fav_key)
  )`,
  `CREATE TABLE IF NOT EXISTS search_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    keyword TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_config (
    id INTEGER PRIMARY KEY,
    config_json TEXT NOT NULL
  )`,
  // --- account security (2026-12) ---
  `CREATE TABLE IF NOT EXISTS auth_throttle (
    throttle_key TEXT PRIMARY KEY,
    failures INTEGER NOT NULL DEFAULT 0,
    last_failure_at INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS schema_meta (
    meta_key TEXT PRIMARY KEY,
    meta_value TEXT NOT NULL
  )`,
  // --- account management (2026-12) ---
  `CREATE TABLE IF NOT EXISTS invites (
    token_hash TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    used_at INTEGER,
    used_by TEXT,
    revoked_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS login_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    at INTEGER NOT NULL,
    success INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT ''
  )`,
  'CREATE INDEX IF NOT EXISTS login_events_at ON login_events (at)',
  'CREATE INDEX IF NOT EXISTS login_events_user_at ON login_events (username, at)',
  // --- hardening (2026-12) ---
  // Server-generated secrets (session HMAC key). Never returned by any API.
  `CREATE TABLE IF NOT EXISTS server_secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
];

/** Columns added to `users` after the first release. */
export const USER_COLUMNS: [string, string][] = [
  ['role', "TEXT NOT NULL DEFAULT 'user'"],
  ['disabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['session_version', 'INTEGER NOT NULL DEFAULT 0'],
  ['last_login_at', 'INTEGER'],
  ['password_changed_at', 'INTEGER'],
];

async function addMissingColumns(
  db: any,
  table: string,
  columns: [string, string][]
): Promise<void> {
  const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
  const have = new Set((results ?? []).map((r: any) => r.name as string));
  for (const [name, def] of columns) {
    if (have.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`).run();
    } catch (err) {
      // Another isolate added it first.
      if (!/duplicate column/i.test(String((err as Error)?.message ?? err))) {
        throw err;
      }
    }
  }
}

/**
 * Before 2026-12, role and ban status lived only in admin_config JSON. Copy
 * them into the users table once; from then on users is the source of truth
 * and the JSON copy is kept in sync for the old admin screens.
 */
async function backfillRolesFromConfig(db: any): Promise<void> {
  const KEY = 'users_role_backfill_v1';
  const done = await db
    .prepare('SELECT meta_value FROM schema_meta WHERE meta_key = ?')
    .bind(KEY)
    .first();
  if (done) return;
  const row = await db
    .prepare('SELECT config_json FROM admin_config WHERE id = 1')
    .first();
  if (row) {
    try {
      const cfg = JSON.parse(row.config_json as string);
      const users: any[] = cfg?.UserConfig?.Users ?? [];
      const stmts = users
        .filter((u) => u && typeof u.username === 'string')
        .map((u) =>
          db
            .prepare(
              'UPDATE users SET role = ?, disabled = ? WHERE username = ?'
            )
            .bind(
              u.role === 'admin' ? 'admin' : 'user',
              u.banned ? 1 : 0,
              u.username
            )
        );
      if (stmts.length) await db.batch(stmts);
    } catch (err) {
      console.error('[D1] role backfill skipped, bad admin_config:', err);
    }
  }
  await db
    .prepare(
      'INSERT OR IGNORE INTO schema_meta (meta_key, meta_value) VALUES (?, ?)'
    )
    .bind(KEY, String(Date.now()))
    .run();
}

async function migrate(db: any): Promise<void> {
  await db.batch(CREATE_TABLES.map((sql) => db.prepare(sql)));
  await addMissingColumns(db, 'users', USER_COLUMNS);
  await backfillRolesFromConfig(db);
}

/**
 * Ensure tables and migrations ran (once per isolate). Returns the binding,
 * or null when D1 is not available — the next call retries.
 */
export async function ensureD1(): Promise<any | null> {
  const db = getD1();
  if (!db) return null;
  if (!schemaReady) {
    await migrate(db); // throws → stays false, the next request retries
    schemaReady = true;
  }
  return db;
}
