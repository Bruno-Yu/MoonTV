/**
 * Login throttling policy (pure functions; storage lives in account.store).
 *
 * Failed logins are counted per (username, client IP) and, more loosely, per
 * client IP. Counters live in D1 so every isolate sees the same numbers; the
 * in-memory limiter in the middleware (5 requests/min/IP) stays in front as
 * a cheap first line. Keying the strict counter on the pair means a friend
 * guessing the owner's password locks only their own IP out of that
 * account, not the owner logging in from elsewhere.
 *
 * - A failure more than WINDOW_MS after the previous failure, or after the
 *   end of the last lock if that is later, starts a new count. (Measuring
 *   only from the previous failure reset the count after any lock longer
 *   than the window, so the 32/60-minute steps were unreachable.)
 * - At `max` failures the key is locked for 1 min, and each further failure
 *   (after the lock ends, within the window) doubles it, up to 60 min.
 * - Attempts during a lock are refused before the password is checked and
 *   do not extend the lock.
 * - A successful login clears the (username, IP) counter, not the IP
 *   counter, so a valid account cannot reset an IP that is guessing others.
 */

export const WINDOW_MS = 15 * 60_000;
export const BASE_LOCK_MS = 60_000;
export const MAX_LOCK_MS = 60 * 60_000;
export const USER_MAX_FAILURES = 5;
export const IP_MAX_FAILURES = 20;

export interface ThrottleRow {
  failures: number;
  last_failure_at: number;
  locked_until: number;
}

/** Strict counter: this username from this IP. */
export function userKey(username: string, ip: string): string {
  return `user:${username}|ip:${ip}`;
}

export function ipKey(ip: string): string {
  return `ip:${ip}`;
}

export function maxFor(key: string): number {
  return key.startsWith('ip:') ? IP_MAX_FAILURES : USER_MAX_FAILURES;
}

/** The row after one more failure at `now`. */
export function nextFailure(
  row: ThrottleRow | null,
  now: number,
  max: number
): ThrottleRow {
  const failures =
    row && now - Math.max(row.last_failure_at, row.locked_until) < WINDOW_MS
      ? row.failures + 1
      : 1;
  const locked_until =
    failures >= max
      ? now + Math.min(BASE_LOCK_MS * 2 ** (failures - max), MAX_LOCK_MS)
      : 0;
  return { failures, last_failure_at: now, locked_until };
}

/** Seconds until the lock ends, or 0 when not locked. */
export function lockedFor(row: ThrottleRow | null, now: number): number {
  if (!row || row.locked_until <= now) return 0;
  return Math.ceil((row.locked_until - now) / 1000);
}
