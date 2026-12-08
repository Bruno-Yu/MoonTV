/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Account state in D1: role, disabled flag, session version, login
 * throttling. The users table is the source of truth for role and status
 * (admin_config's Users list is a copy kept for the old screens).
 *
 * Only the cloudflare-d1 storage mode has an account store; other modes get
 * null and keep their previous behaviour.
 */

import { ensureD1 } from './d1.schema';
import {
  BASE_LOCK_MS,
  lockedFor,
  MAX_LOCK_MS,
  maxFor,
  ThrottleRow,
  WINDOW_MS,
} from './login-throttle';
import { hashPassword, randomToken, sha256Hex } from './password';

export type Role = 'owner' | 'admin' | 'user';

export interface AccountRow {
  username: string;
  role: 'admin' | 'user';
  disabled: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export type InviteStatus = 'active' | 'used' | 'expired' | 'revoked';

export interface InviteRow {
  id: string; // token_hash; cannot be used to redeem
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  note: string;
  usedAt: number | null;
  usedBy: string | null;
  revokedAt: number | null;
  status: InviteStatus;
}

export interface LoginEvent {
  username: string;
  at: number;
  success: boolean;
  reason: string;
  ip: string;
  userAgent: string;
}

export const INVITE_TTL_MS = 7 * 24 * 3600_000;
export const LOGIN_HISTORY_MS = 90 * 24 * 3600_000;

export function inviteStatus(
  r: {
    used_at: unknown;
    revoked_at: unknown;
    expires_at: unknown;
  },
  now = Date.now()
): InviteStatus {
  if (r.used_at != null) return 'used';
  if (r.revoked_at != null) return 'revoked';
  if (Number(r.expires_at) <= now) return 'expired';
  return 'active';
}

export interface SessionState {
  role: 'admin' | 'user';
  disabled: boolean;
  sessionVersion: number;
}

/**
 * Session state is read from D1 on every protected request (TTL 0). A short
 * cache looked safe, but in the Pages build every route function and the
 * middleware hold their own copy of this module, so a ban made through
 * /api/admin/user could not clear the copy used by /api/playrecords: the
 * banned user's next requests kept working for up to the TTL (seen on the
 * local wrangler run). One indexed D1 read per request is cheap at this
 * scale. Static assets never reach this code (middleware matcher, skip list).
 */
export const STATE_TTL_MS = 0;
const stateCache = new Map<
  string,
  { at: number; state: SessionState | null }
>();

export function clearSessionStateCache(): void {
  stateCache.clear();
  ownerCache = null;
}

// The owner has no users row; their session version lives in schema_meta.
const OWNER_SV_KEY = 'owner_session_version';
let ownerCache: { at: number; sv: number } | null = null;

export class D1AccountStore {
  private async db(): Promise<any> {
    const db = await ensureD1();
    if (!db) throw new Error('D1 binding unavailable');
    return db;
  }

  /**
   * @param fresh skip the cache — required when issuing a cookie, which must
   *   carry the current session version, not one another isolate replaced.
   */
  async getSessionState(
    username: string,
    fresh = false
  ): Promise<SessionState | null> {
    const hit = stateCache.get(username);
    const now = Date.now();
    if (!fresh && hit && now - hit.at < STATE_TTL_MS) return hit.state;
    const db = await this.db();
    const row = await db
      .prepare(
        'SELECT role, disabled, session_version FROM users WHERE username = ?'
      )
      .bind(username)
      .first();
    const state: SessionState | null = row
      ? {
          role: row.role === 'admin' ? 'admin' : 'user',
          disabled: Number(row.disabled) === 1,
          sessionVersion: Number(row.session_version) || 0,
        }
      : null;
    stateCache.set(username, { at: now, state });
    return state;
  }

  /** Drop the cached state (e.g. after creating the account). */
  forget(username: string): void {
    stateCache.delete(username);
  }

  async getOwnerSessionVersion(fresh = false): Promise<number> {
    const now = Date.now();
    if (!fresh && ownerCache && now - ownerCache.at < STATE_TTL_MS) {
      return ownerCache.sv;
    }
    const db = await this.db();
    const row = await db
      .prepare('SELECT meta_value FROM schema_meta WHERE meta_key = ?')
      .bind(OWNER_SV_KEY)
      .first();
    const sv = row ? Number(row.meta_value) || 0 : 0;
    ownerCache = { at: now, sv };
    return sv;
  }

  /** Sign the owner out on every device (server-side logout). */
  async bumpOwnerSessionVersion(): Promise<void> {
    const db = await this.db();
    await db
      .prepare(
        `INSERT INTO schema_meta (meta_key, meta_value) VALUES (?, '1')
         ON CONFLICT(meta_key) DO UPDATE SET
           meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT)`
      )
      .bind(OWNER_SV_KEY)
      .run();
    ownerCache = null;
  }

  private async update(
    username: string,
    setSql: string,
    params: unknown[]
  ): Promise<boolean> {
    const db = await this.db();
    const exists = await db
      .prepare('SELECT 1 AS x FROM users WHERE username = ?')
      .bind(username)
      .first();
    if (!exists) return false;
    await db
      .prepare(`UPDATE users SET ${setSql} WHERE username = ?`)
      .bind(...params, username)
      .run();
    stateCache.delete(username);
    return true;
  }

  /** Sign the user out everywhere on their next request. */
  bumpSessionVersion(username: string): Promise<boolean> {
    return this.update(username, 'session_version = session_version + 1', []);
  }

  setDisabled(username: string, disabled: boolean): Promise<boolean> {
    return this.update(
      username,
      'disabled = ?, session_version = session_version + 1',
      [disabled ? 1 : 0]
    );
  }

  setRole(username: string, role: 'admin' | 'user'): Promise<boolean> {
    return this.update(
      username,
      'role = ?, session_version = session_version + 1',
      [role]
    );
  }

  async setPassword(username: string, password: string): Promise<boolean> {
    return this.update(
      username,
      'password_hash = ?, password_changed_at = ?, session_version = session_version + 1',
      [await hashPassword(password), Date.now()]
    );
  }

  touchLogin(username: string): Promise<boolean> {
    return this.update(username, 'last_login_at = ?', [Date.now()]);
  }

  // ---- login throttling ----

  private async throttleRow(key: string): Promise<ThrottleRow | null> {
    const db = await this.db();
    const row = await db
      .prepare(
        'SELECT failures, last_failure_at, locked_until FROM auth_throttle WHERE throttle_key = ?'
      )
      .bind(key)
      .first();
    return row
      ? {
          failures: Number(row.failures),
          last_failure_at: Number(row.last_failure_at),
          locked_until: Number(row.locked_until),
        }
      : null;
  }

  /** Longest remaining lock (seconds) over the keys, 0 when none. */
  async lockedFor(keys: string[], now = Date.now()): Promise<number> {
    let max = 0;
    for (const k of keys) {
      max = Math.max(max, lockedFor(await this.throttleRow(k), now));
    }
    return max;
  }

  /**
   * One atomic UPSERT per key (same rule as nextFailure() in
   * login-throttle.ts): concurrent failures cannot overwrite each other.
   */
  async recordFailure(keys: string[], now = Date.now()): Promise<void> {
    const db = await this.db();
    // ?1 key, ?2 now, ?3 window, ?4 max failures, ?5 base lock, ?6 max lock
    const n = `CASE WHEN ?2 - MAX(last_failure_at, locked_until) < ?3
                THEN failures + 1 ELSE 1 END`;
    for (const k of keys) {
      await db
        .prepare(
          `INSERT INTO auth_throttle (throttle_key, failures, last_failure_at, locked_until)
           VALUES (?1, 1, ?2, CASE WHEN 1 >= ?4 THEN ?2 + ?5 ELSE 0 END)
           ON CONFLICT(throttle_key) DO UPDATE SET
             failures = ${n},
             last_failure_at = ?2,
             locked_until = CASE WHEN ${n} >= ?4
               THEN ?2 + MIN(?5 * (1 << MIN(${n} - ?4, 20)), ?6)
               ELSE 0 END`
        )
        .bind(k, now, WINDOW_MS, maxFor(k), BASE_LOCK_MS, MAX_LOCK_MS)
        .run();
    }
  }

  /** Drop counters that are unlocked and outside the window. */
  async pruneThrottle(now = Date.now()): Promise<void> {
    const db = await this.db();
    await db
      .prepare(
        'DELETE FROM auth_throttle WHERE locked_until < ? AND last_failure_at < ?'
      )
      .bind(now, now - WINDOW_MS)
      .run();
  }

  async clearThrottle(key: string): Promise<void> {
    const db = await this.db();
    await db
      .prepare('DELETE FROM auth_throttle WHERE throttle_key = ?')
      .bind(key)
      .run();
  }

  // ---- accounts ----

  async listUsers(): Promise<AccountRow[]> {
    const db = await this.db();
    const { results } = await db
      .prepare(
        'SELECT username, role, disabled, created_at, last_login_at FROM users ORDER BY created_at ASC'
      )
      .all();
    return (results ?? []).map((r: any) => ({
      username: r.username,
      role: r.role === 'admin' ? 'admin' : 'user',
      disabled: Number(r.disabled) === 1,
      createdAt: Number(r.created_at),
      lastLoginAt: r.last_login_at == null ? null : Number(r.last_login_at),
    }));
  }

  async getUser(username: string): Promise<AccountRow | null> {
    return (
      (await this.listUsers()).find((u) => u.username === username) ?? null
    );
  }

  /**
   * Delete the account and everything stored for it (play records,
   * favorites, search history). Login history and invites it created stay
   * (audit; login history is pruned after 90 days anyway).
   */
  async deleteUser(username: string): Promise<boolean> {
    const db = await this.db();
    const exists = await db
      .prepare('SELECT 1 AS x FROM users WHERE username = ?')
      .bind(username)
      .first();
    if (!exists) return false;
    await db.batch(
      ['users', 'play_records', 'favorites', 'search_history'].map((t) =>
        db.prepare(`DELETE FROM ${t} WHERE username = ?`).bind(username)
      )
    );
    stateCache.delete(username);
    return true;
  }

  // ---- invites ----

  /** Returns the raw token once; only its SHA-256 is stored. */
  async createInvite(
    createdBy: string,
    note = '',
    ttlMs = INVITE_TTL_MS,
    now = Date.now()
  ): Promise<{ token: string; id: string; expiresAt: number }> {
    const db = await this.db();
    const token = randomToken();
    const id = await sha256Hex(token);
    const expiresAt = now + ttlMs;
    await db
      .prepare(
        'INSERT INTO invites (token_hash, created_by, created_at, expires_at, note) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, createdBy, now, expiresAt, note.slice(0, 100))
      .run();
    return { token, id, expiresAt };
  }

  async listInvites(now = Date.now()): Promise<InviteRow[]> {
    const db = await this.db();
    const { results } = await db
      .prepare(
        'SELECT token_hash, created_by, created_at, expires_at, note, used_at, used_by, revoked_at FROM invites ORDER BY created_at DESC LIMIT 100'
      )
      .all();
    return (results ?? []).map((r: any) => ({
      id: r.token_hash,
      createdBy: r.created_by,
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      note: r.note ?? '',
      usedAt: r.used_at == null ? null : Number(r.used_at),
      usedBy: r.used_by ?? null,
      revokedAt: r.revoked_at == null ? null : Number(r.revoked_at),
      status: inviteStatus(r, now),
    }));
  }

  /** Revoke an unused invite. false when unknown or already used/revoked. */
  async revokeInvite(id: string, now = Date.now()): Promise<boolean> {
    const db = await this.db();
    const res = await db
      .prepare(
        'UPDATE invites SET revoked_at = ? WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL'
      )
      .bind(now, id)
      .run();
    return Number(res?.meta?.changes ?? 0) === 1;
  }

  async inviteStatusByToken(
    token: string,
    now = Date.now()
  ): Promise<{ status: InviteStatus; expiresAt: number } | null> {
    const db = await this.db();
    const r = await db
      .prepare(
        'SELECT expires_at, used_at, revoked_at FROM invites WHERE token_hash = ?'
      )
      .bind(await sha256Hex(token))
      .first();
    if (!r) return null;
    return { status: inviteStatus(r, now), expiresAt: Number(r.expires_at) };
  }

  /**
   * Create the account and consume the invite in one D1 transaction: the
   * user row is inserted only while the invite is unused, unrevoked and
   * unexpired, and the invite is marked used in the same batch. Two
   * concurrent redemptions cannot both succeed; a taken username rolls the
   * whole batch back and leaves the invite usable.
   */
  async redeemInvite(
    token: string,
    username: string,
    password: string,
    now = Date.now()
  ): Promise<'ok' | 'invalid' | 'taken'> {
    const db = await this.db();
    const id = await sha256Hex(token);
    const hash = await hashPassword(password);
    const valid =
      'token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?';
    let results: any[];
    try {
      results = await db.batch([
        db
          .prepare(
            `INSERT INTO users (username, password_hash, created_at, password_changed_at)
             SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM invites WHERE ${valid})`
          )
          .bind(username, hash, now, now, id, now),
        db
          .prepare(`UPDATE invites SET used_at = ?, used_by = ? WHERE ${valid}`)
          .bind(now, username, id, now),
      ]);
    } catch (err) {
      if (
        /UNIQUE|PRIMARY KEY|constraint/i.test(
          String((err as Error)?.message ?? err)
        )
      ) {
        return 'taken';
      }
      throw err;
    }
    stateCache.delete(username);
    // Only the transaction that actually flipped used_at from NULL wins. (The
    // old check, "used_by = username", let a second concurrent request with
    // the same name succeed too and get its own session.)
    const changes = (r: any) => Number(r?.meta?.changes ?? 0);
    return changes(results?.[0]) === 1 && changes(results?.[1]) === 1
      ? 'ok'
      : 'invalid';
  }

  // ---- login history ----

  async recordLogin(e: LoginEvent): Promise<void> {
    const db = await this.db();
    await db
      .prepare(
        'INSERT INTO login_events (username, at, success, reason, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(
        e.username.slice(0, 64),
        e.at,
        e.success ? 1 : 0,
        e.reason,
        e.ip.slice(0, 64),
        e.userAgent.slice(0, 256)
      )
      .run();
  }

  async listLogins(
    opts: { username?: string; limit?: number; since?: number } = {}
  ): Promise<LoginEvent[]> {
    const db = await this.db();
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
    const since = opts.since ?? 0;
    const stmt = opts.username
      ? db
          .prepare(
            'SELECT * FROM login_events WHERE username = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT ?'
          )
          .bind(opts.username, since, limit)
      : db
          .prepare(
            'SELECT * FROM login_events WHERE at >= ? ORDER BY at DESC, id DESC LIMIT ?'
          )
          .bind(since, limit);
    const { results } = await stmt.all();
    return (results ?? []).map((r: any) => ({
      username: r.username,
      at: Number(r.at),
      success: Number(r.success) === 1,
      reason: r.reason ?? '',
      ip: r.ip ?? '',
      userAgent: r.user_agent ?? '',
    }));
  }

  /** Drop login history older than 90 days. */
  async pruneLogins(now = Date.now()): Promise<void> {
    const db = await this.db();
    await db
      .prepare('DELETE FROM login_events WHERE at < ?')
      .bind(now - LOGIN_HISTORY_MS)
      .run();
    await this.pruneThrottle(now);
  }
}

let store: D1AccountStore | null = null;

export function getAccountStore(): D1AccountStore | null {
  if (process.env.NEXT_PUBLIC_STORAGE_TYPE !== 'cloudflare-d1') return null;
  if (!store) store = new D1AccountStore();
  return store;
}
