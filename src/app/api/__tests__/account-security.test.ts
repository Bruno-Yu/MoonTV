/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Account security in production mode (Cloudflare D1), end to end through the
// real routes, middleware and SQL (sql.js):
//  - stored passwords are salted PBKDF2; legacy HMAC hashes upgrade on login
//  - ban / demote / password change / delete revoke existing cookies on the
//    next request, also in another isolate (fresh module registry, same D1)
//  - failed logins lock the username / IP across isolates, with backoff
// Each test here fails against the code before 2026-12 (cookie never checked
// against D1, hash = HMAC(password, password), no D1 throttle).
import { App, cleanupApp, loadApp } from '@/test-utils/app';
import {
  hmacHex,
  legacyUserCookie,
  request,
  TEST_SESSION_SECRET,
  userCookie,
} from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';
import { createSqliteD1, SqliteD1 } from '@/test-utils/sqlite-d1';

const mockCtx = jest.fn();
jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: () => mockCtx() }),
  { virtual: true }
);

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  cleanupApp();
});

const SECRET = 'site-secret';
const ENV = { USERNAME: 'boss', PASSWORD: SECRET };

/** One "isolate": fresh modules (caches, counters) on the shared database. */
async function isolate(d1: SqliteD1): Promise<App> {
  return loadApp('cloudflare-d1', ENV, {
    beforeLoad: (a) => {
      a.d1 = d1;
      mockCtx.mockReturnValue({ env: { moontv_db: d1 } });
    },
  });
}

function authCookie(res: Response): string | null {
  const m = (res.headers.get('set-cookie') ?? '').match(/(?:^|, )auth=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function login(
  app: App,
  username: string,
  password: string,
  ip = '198.51.100.7'
) {
  const res = await app.route('login').POST(
    request('/api/login', {
      method: 'POST',
      body: { username, password },
      headers: { 'cf-connecting-ip': ip },
    })
  );
  return { status: res.status, cookie: authCookie(res), res };
}

const passes = async (app: App, cookie: string, path = '/api/favorites') =>
  (await app.middleware(request(path, { cookie }))).headers.get(
    'x-middleware-next'
  ) === '1';

async function adminAction(app: App, body: Record<string, unknown>) {
  const res = await app.route('admin/user').POST(
    request('/api/admin/user', {
      method: 'POST',
      cookie: await userCookie('boss', TEST_SESSION_SECRET),
      body,
    })
  );
  return res.status;
}

let d1: SqliteD1;
let app: App;
beforeEach(async () => {
  d1 = await createSqliteD1();
  app = await isolate(d1);
  expect(
    await adminAction(app, {
      action: 'add',
      targetUsername: 'fay',
      targetPassword: 'popcorn-42',
    })
  ).toBe(200);
});

const row = (u: string) =>
  d1.query('SELECT * FROM users WHERE username = ?', [u])[0];

describe('password storage', () => {
  it('stores a salted PBKDF2 hash with its parameters, unique per user', async () => {
    await adminAction(app, {
      action: 'add',
      targetUsername: 'gus',
      targetPassword: 'popcorn-42',
    });
    const [a, b] = [row('fay').password_hash, row('gus').password_hash];
    expect(a).toMatch(/^pbkdf2-sha256\$100000\$/);
    expect(a).not.toBe(b); // same password, different salt
  });

  it('upgrades a legacy HMAC(password, password) hash on a correct login', async () => {
    d1.query('UPDATE users SET password_hash = ? WHERE username = ?', [
      await hmacHex('old-pass', 'old-pass'),
      'fay',
    ]);
    expect((await login(app, 'fay', 'wrong')).status).toBe(401);
    expect(row('fay').password_hash).toMatch(/^[0-9a-f]{64}$/); // untouched

    const ok = await login(app, 'fay', 'old-pass');
    expect(ok.status).toBe(200);
    expect(row('fay').password_hash).toMatch(/^pbkdf2-sha256\$100000\$/);
    // and the upgraded hash still accepts the same password
    expect((await login(app, 'fay', 'old-pass')).status).toBe(200);
    expect((await login(app, 'fay', 'wrong')).status).toBe(401);
  });

  it('records the last login time', async () => {
    expect(row('fay').last_login_at).toBeNull();
    await login(app, 'fay', 'popcorn-42');
    expect(row('fay').last_login_at).toBeGreaterThan(0);
  });
});

describe('revocation takes effect on the next request', () => {
  let cookie: string;
  beforeEach(async () => {
    const r = await login(app, 'fay', 'popcorn-42');
    expect(r.status).toBe(200);
    cookie = r.cookie!;
    expect(await passes(app, cookie)).toBe(true);
  });

  it('ban: the existing cookie is rejected, in this and in another isolate', async () => {
    const other = await isolate(d1);
    expect(await passes(other, cookie)).toBe(true); // other isolate saw it valid

    expect(
      await adminAction(app, { action: 'ban', targetUsername: 'fay' })
    ).toBe(200);
    expect(await passes(app, cookie)).toBe(false);
    expect(row('fay').disabled).toBe(1);

    // the other isolate (or another route's module copy) rejects it on the
    // very next request: no state cache to wait out
    expect(await passes(other, cookie)).toBe(false);
    // and the banned user cannot log in again
    expect((await login(other, 'fay', 'popcorn-42')).status).toBe(403);
  });

  it('a fresh isolate rejects a banned user immediately (no cache)', async () => {
    await adminAction(app, { action: 'ban', targetUsername: 'fay' });
    expect(await passes(await isolate(d1), cookie)).toBe(false);
  });

  it('unban lets the user log in again, but the old cookie stays dead', async () => {
    await adminAction(app, { action: 'ban', targetUsername: 'fay' });
    await adminAction(app, { action: 'unban', targetUsername: 'fay' });
    expect(await passes(app, cookie)).toBe(false);
    const again = await login(app, 'fay', 'popcorn-42');
    expect(again.status).toBe(200);
    expect(await passes(app, again.cookie!)).toBe(true);
  });

  it('demotion: an admin cookie dies and the new login is a plain user', async () => {
    await adminAction(app, { action: 'setAdmin', targetUsername: 'fay' });
    const asAdmin = (await login(app, 'fay', 'popcorn-42')).cookie!;
    const cfg = (c: string) =>
      app
        .route('admin/config')
        .GET(request('/api/admin/config', { cookie: c }));
    expect((await cfg(asAdmin)).status).toBe(200);

    await adminAction(app, { action: 'cancelAdmin', targetUsername: 'fay' });
    expect(await passes(app, asAdmin)).toBe(false);
    expect((await cfg(asAdmin)).status).toBe(401);

    // another isolate whose admin_config cache still says "admin"
    const stale = await isolate(d1);
    stale.config
      .getConfig()
      .UserConfig.Users.find((u: any) => u.username === 'fay')!.role = 'admin';
    const asUser = (await login(stale, 'fay', 'popcorn-42')).cookie!;
    const res = await stale
      .route('admin/config')
      .GET(request('/api/admin/config', { cookie: asUser }));
    expect(res.status).toBe(401); // role comes from D1, not the stale cache
  });

  it('password change and deletion revoke the cookie', async () => {
    const { getAccountStore } = await import('@/lib/account.store');
    // the store module of this test's registry talks to the same D1
    await getAccountStore()!.setPassword('fay', 'new-pass-1');
    // `app` still has fay's old state cached; its login must not reuse it
    expect(await passes(await isolate(d1), cookie)).toBe(false);

    const fresh = (await login(app, 'fay', 'new-pass-1')).cookie!;
    expect(await passes(await isolate(d1), fresh)).toBe(true);
    d1.query('DELETE FROM users WHERE username = ?', ['fay']);
    expect(await passes(await isolate(d1), fresh)).toBe(false);
  });

  it('/api/auth/me reports a revoked session as signed out', async () => {
    const me = async (c: string) =>
      await (
        await app.route('auth/me').GET(request('/api/auth/me', { cookie: c }))
      ).json();
    expect(await me(cookie)).toEqual({
      authenticated: true,
      username: 'fay',
      role: 'user',
    });
    await adminAction(app, { action: 'ban', targetUsername: 'fay' });
    expect(await me(cookie)).toEqual({ authenticated: false });
  });
});

describe('session cookies', () => {
  it('rejects the old never-expiring cookie format', async () => {
    expect(await passes(app, await legacyUserCookie('fay', SECRET))).toBe(
      false
    );
    expect(await passes(app, await legacyUserCookie('boss', SECRET))).toBe(
      false
    );
  });

  it('rejects an expired cookie and one past the 30-day absolute limit', async () => {
    const now = Date.now();
    const expired = await userCookie('boss', TEST_SESSION_SECRET, {
      iat: now - 4 * 864e5,
      exp: now - 1,
    });
    expect(await passes(app, expired)).toBe(false);
    const ancient = await userCookie('boss', TEST_SESSION_SECRET, {
      iat: now - 31 * 864e5,
      exp: now + 864e5,
    });
    expect(await passes(app, ancient)).toBe(false);
  });

  it('rejects a cookie whose session version was tampered with', async () => {
    const real = JSON.parse(
      decodeURIComponent((await login(app, 'fay', 'popcorn-42')).cookie!)
    );
    const forged = encodeURIComponent(
      JSON.stringify({ ...real, sv: real.sv + 1 })
    );
    expect(await passes(app, forged)).toBe(false);
  });

  it('slides: a day-old session is renewed for another 3 days, a fresh one is not', async () => {
    const now = Date.now();
    const fresh = await userCookie('boss', TEST_SESSION_SECRET, {
      iat: now - 1000,
      exp: now - 1000 + 3 * 864e5,
    });
    const res1 = await app.middleware(request('/', { cookie: fresh }));
    expect(res1.headers.get('set-cookie')).toBeNull();

    const dayOld = await userCookie('boss', TEST_SESSION_SECRET, {
      iat: now - 25 * 3600e3,
      exp: now - 25 * 3600e3 + 3 * 864e5,
    });
    const res2 = await app.middleware(request('/', { cookie: dayOld }));
    expect(res2.headers.get('x-middleware-next')).toBe('1');
    const renewed = JSON.parse(decodeURIComponent(authCookie(res2)!));
    expect(renewed.exp).toBeGreaterThanOrEqual(now + 3 * 864e5 - 1000);
    expect(renewed.iat).toBe(now - 25 * 3600e3); // absolute limit keeps counting
    expect(res2.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  });
});

describe('login throttling (D1, shared by isolates)', () => {
  it('locks a username from one IP after 5 failures, even for the right password, and backs off', async () => {
    const t0 = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(t0);
    const IP = '203.0.113.7';
    for (let i = 0; i < 5; i++) {
      // a new isolate per attempt: the in-memory limiter cannot help here
      expect((await login(await isolate(d1), 'fay', 'nope', IP)).status).toBe(
        401
      );
    }
    const locked = await login(await isolate(d1), 'fay', 'popcorn-42', IP);
    expect(locked.status).toBe(429);
    expect(Number(locked.res.headers.get('retry-after'))).toBe(60);
    expect((await locked.res.json()).error).toMatch(/分鐘後再試/);

    // after the 1-minute lock another failure locks for 2 minutes
    clock.mockReturnValue(t0 + 61_000);
    expect((await login(app, 'fay', 'nope', IP)).status).toBe(401);
    const again = await login(app, 'fay', 'popcorn-42', IP);
    expect(again.status).toBe(429);
    expect(Number(again.res.headers.get('retry-after'))).toBe(120);

    // once that passes, the right password works and clears the counter
    clock.mockReturnValue(t0 + 61_000 + 121_000);
    expect((await login(app, 'fay', 'popcorn-42', IP)).status).toBe(200);
    expect(
      d1.query('SELECT * FROM auth_throttle WHERE throttle_key = ?', [
        `user:fay|ip:${IP}`,
      ])
    ).toEqual([]);
  });

  it('locks an IP after 20 failures across different usernames', async () => {
    for (let i = 0; i < 20; i++) {
      expect(
        (await login(await isolate(d1), `ghost${i}`, 'x', '192.0.2.9')).status
      ).toBe(401);
    }
    expect((await login(app, 'fay', 'popcorn-42', '192.0.2.9')).status).toBe(
      429
    );
    expect((await login(app, 'fay', 'popcorn-42', '192.0.2.10')).status).toBe(
      200
    );
  });

  it('also protects the owner account', async () => {
    for (let i = 0; i < 5; i++) {
      await login(await isolate(d1), 'boss', 'guess', '198.18.0.1');
    }
    expect((await login(app, 'boss', SECRET, '198.18.0.1')).status).toBe(429);
  });

  it('failures spread out more than 15 minutes apart do not add up', async () => {
    const t0 = Date.now();
    const clock = jest.spyOn(Date, 'now');
    for (let i = 0; i < 6; i++) {
      clock.mockReturnValue(t0 + i * 16 * 60_000);
      expect((await login(app, 'fay', 'nope', '10.0.0.1')).status).toBe(401);
    }
  });
});

describe('runtime migration of an existing production database', () => {
  it('adds the new columns, copies roles and bans from admin_config, and is idempotent', async () => {
    const old = await createSqliteD1();
    old.query(
      'CREATE TABLE users (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL)'
    );
    old.query(
      'CREATE TABLE admin_config (id INTEGER PRIMARY KEY, config_json TEXT NOT NULL)'
    );
    for (const u of ['ann', 'ben', 'cat']) {
      old.query('INSERT INTO users VALUES (?, ?, ?)', [
        u,
        await hmacHex('pw-' + u, 'pw-' + u),
        1,
      ]);
    }
    old.query('INSERT INTO admin_config VALUES (1, ?)', [
      JSON.stringify({
        UserConfig: {
          AllowRegister: false,
          Users: [
            { username: 'boss', role: 'owner' },
            { username: 'ann', role: 'admin' },
            { username: 'ben', role: 'user', banned: true },
            { username: 'cat', role: 'user' },
          ],
        },
        SiteConfig: {},
        SourceConfig: [],
      }),
    ]);

    const a = await isolate(old);
    // first D1 access runs the migration
    expect((await login(a, 'cat', 'pw-cat')).status).toBe(200);
    const users = () =>
      Object.fromEntries(
        old
          .query('SELECT username, role, disabled, session_version FROM users')
          .map((r) => [r.username, r])
      );
    expect(users()).toEqual({
      ann: { username: 'ann', role: 'admin', disabled: 0, session_version: 0 },
      ben: { username: 'ben', role: 'user', disabled: 1, session_version: 0 },
      cat: { username: 'cat', role: 'user', disabled: 0, session_version: 0 },
    });
    expect((await login(a, 'ben', 'pw-ben')).status).toBe(403);

    // a later change must not be overwritten by a second migration run
    old.query("UPDATE users SET role = 'user' WHERE username = 'ann'");
    const b = await isolate(old);
    expect((await login(b, 'ann', 'pw-ann')).status).toBe(200);
    expect(users().ann.role).toBe('user');
    expect(old.query('SELECT meta_key FROM schema_meta')).toEqual([
      { meta_key: 'users_role_backfill_v1' },
    ]);
  });
});
