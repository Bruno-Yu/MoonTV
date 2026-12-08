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
import { lockedFor, maxFor, nextFailure, ThrottleRow } from './login-throttle';
import { hashPassword } from './password';

export type Role = 'owner' | 'admin' | 'user';

export interface SessionState {
  role: 'admin' | 'user';
  disabled: boolean;
  sessionVersion: number;
}

/**
 * Session state is cached per isolate for a few seconds: one page load fires
 * several API calls, which then cost one D1 read instead of one each. Writes
 * made in this isolate drop the entry at once; another isolate may serve the
 * old state for at most STATE_TTL_MS. Static assets never reach this code
 * (middleware matcher and skip list).
 */
export const STATE_TTL_MS = 5_000;
const stateCache = new Map<
  string,
  { at: number; state: SessionState | null }
>();

export function clearSessionStateCache(): void {
  stateCache.clear();
}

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

  async recordFailure(keys: string[], now = Date.now()): Promise<void> {
    const db = await this.db();
    for (const k of keys) {
      const next = nextFailure(await this.throttleRow(k), now, maxFor(k));
      await db
        .prepare(
          `INSERT INTO auth_throttle (throttle_key, failures, last_failure_at, locked_until)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(throttle_key) DO UPDATE SET
             failures = excluded.failures,
             last_failure_at = excluded.last_failure_at,
             locked_until = excluded.locked_until`
        )
        .bind(k, next.failures, next.last_failure_at, next.locked_until)
        .run();
    }
  }

  async clearThrottle(key: string): Promise<void> {
    const db = await this.db();
    await db
      .prepare('DELETE FROM auth_throttle WHERE throttle_key = ?')
      .bind(key)
      .run();
  }
}

let store: D1AccountStore | null = null;

export function getAccountStore(): D1AccountStore | null {
  if (process.env.NEXT_PUBLIC_STORAGE_TYPE !== 'cloudflare-d1') return null;
  if (!store) store = new D1AccountStore();
  return store;
}
