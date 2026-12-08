// Lockout policy: how many failures, how long, and when counting restarts.
// The D1 storage of these rows is covered in account-security.test.ts.
import {
  ipKey,
  lockedFor,
  maxFor,
  nextFailure,
  userKey,
  WINDOW_MS,
} from '../login-throttle';

const T = 1_700_000_000_000;

function fail(times: number, max: number, start = T, gap = 1000) {
  let row = null as ReturnType<typeof nextFailure> | null;
  for (let i = 0; i < times; i++) row = nextFailure(row, start + i * gap, max);
  return row!;
}

it('allows 5 failures per username and 20 per IP before locking', () => {
  expect(maxFor(userKey('fay', '1.2.3.4'))).toBe(5);
  expect(maxFor(ipKey('1.2.3.4'))).toBe(20);
  expect(fail(4, 5).locked_until).toBe(0);
  const fifth = fail(5, 5);
  expect(lockedFor(fifth, fifth.last_failure_at)).toBe(60);
});

it('doubles the lock for each further failure, capped at one hour', () => {
  const lockAfter = (n: number) => {
    const r = fail(n, 5);
    return lockedFor(r, r.last_failure_at);
  };
  expect([5, 6, 7, 8, 9, 10, 11].map(lockAfter)).toEqual([
    60, 120, 240, 480, 960, 1920, 3600,
  ]);
  expect(lockAfter(30)).toBe(3600);
});

it('restarts the count when the previous failure is older than the window', () => {
  const r = fail(4, 5);
  expect(nextFailure(r, r.last_failure_at + WINDOW_MS, 5).failures).toBe(1);
  expect(nextFailure(r, r.last_failure_at + WINDOW_MS - 1, 5).failures).toBe(5);
});

it('reports no lock for a missing row or after the lock ended', () => {
  expect(lockedFor(null, T)).toBe(0);
  const r = fail(5, 5);
  expect(lockedFor(r, r.locked_until)).toBe(0);
  expect(lockedFor(r, r.locked_until - 1)).toBe(1);
});
