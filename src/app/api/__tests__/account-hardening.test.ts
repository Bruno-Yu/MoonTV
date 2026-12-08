/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Fixes for the 2026-12-08 security review of the account system (F1–F11)
// and for config.ts reading D1 at module scope. Every test here fails on
// Bruno-Yu/acct-2-management @ 8fcb7e8.
import { App, cleanupApp, loadApp } from '@/test-utils/app';
import {
  encodeAuthCookie,
  request,
  TEST_SESSION_SECRET,
  userCookie,
} from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';
import { createSqliteD1, SqliteD1 } from '@/test-utils/sqlite-d1';

import { nextFailure, WINDOW_MS } from '@/lib/login-throttle';
import { safeRedirect } from '@/lib/safe-redirect';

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

const OWNER_PW = 'owner-env-password';
const PW = 'popcorn-42';

async function isolate(
  d1: SqliteD1,
  env: Record<string, string | undefined> = {}
): Promise<App> {
  return loadApp(
    'cloudflare-d1',
    { USERNAME: 'boss', PASSWORD: OWNER_PW, ...env },
    {
      beforeLoad: (a) => {
        a.d1 = d1;
        mockCtx.mockReturnValue({ env: { moontv_db: d1 } });
      },
    }
  );
}

function authCookie(res: Response): string | null {
  const m = (res.headers.get('set-cookie') ?? '').match(/(?:^|, )auth=([^;]*)/);
  return m && m[1] ? decodeURIComponent(m[1]) : null;
}

let d1: SqliteD1;
let app: App;
let boss: string;

async function call(
  method: 'GET' | 'POST',
  path: string,
  cookie: string | undefined,
  body?: unknown,
  headers: Record<string, string> = {},
  on: App = app
) {
  const res = await on
    .route(path)
    [method](request(`/api/${path}`, { method, cookie, body, headers }));
  return { status: res.status, body: await res.json(), res };
}

async function login(
  username: string,
  password: string,
  ip: string | null = '198.51.100.1',
  on: App = app,
  extraHeaders: Record<string, string> = {}
) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (ip) headers['cf-connecting-ip'] = ip;
  const res = await on.route('login').POST(
    request('/api/login', {
      method: 'POST',
      body: { username, password },
      headers,
    })
  );
  return { status: res.status, cookie: authCookie(res), res };
}

const passes = async (cookie: string, on: App = app, path = '/api/favorites') =>
  (await on.middleware(request(path, { cookie }))).headers.get(
    'x-middleware-next'
  ) === '1';

async function addUser(name: string, as = boss) {
  return call('POST', 'admin/user', as, {
    action: 'add',
    targetUsername: name,
    targetPassword: PW,
  });
}

async function createInvite(): Promise<string> {
  const r = await call('POST', 'admin/invites', boss, { action: 'create' });
  return r.body.url.split('/invite/')[1];
}

beforeEach(async () => {
  d1 = await createSqliteD1();
  app = await isolate(d1);
  boss = await userCookie('boss');
});

describe('F1 session secret is not the owner PASSWORD', () => {
  it('without SESSION_SECRET, D1 generates one 256-bit secret that all isolates share', async () => {
    const a = await isolate(d1, { SESSION_SECRET: undefined });
    const b = await isolate(d1, { SESSION_SECRET: undefined });
    // the owner logs in on isolate a, the cookie works on isolate b
    const r = await login('boss', OWNER_PW, '198.51.100.1', a);
    expect(r.status).toBe(200);
    expect(await passes(r.cookie!, b)).toBe(true);

    const rows = d1.query('SELECT name, value FROM server_secrets');
    expect(rows).toHaveLength(1);
    expect(rows[0].value).toMatch(/^[0-9a-f]{64}$/);
    // a cookie signed with PASSWORD (the old key) is refused
    expect(await passes(await userCookie('boss', OWNER_PW), b)).toBe(false);
    // the secret never appears in API responses
    for (const path of ['admin/config', 'account', 'admin/user']) {
      const res = await call('GET', path, r.cookie!, undefined, {}, a);
      expect(JSON.stringify(res.body)).not.toContain(rows[0].value);
    }
  });

  it('keeps an existing secret (INSERT OR IGNORE, then read back)', async () => {
    await isolate(d1, { SESSION_SECRET: undefined }).then((a) =>
      login('boss', OWNER_PW, '198.51.100.1', a)
    );
    const first = d1.query('SELECT value FROM server_secrets')[0].value;
    const c = await isolate(d1, { SESSION_SECRET: undefined });
    await login('boss', OWNER_PW, '198.51.100.1', c);
    expect(d1.query('SELECT value FROM server_secrets')).toEqual([
      { value: first },
    ]);
  });

  it('uses SESSION_SECRET from the env when set', async () => {
    const r = await login('boss', OWNER_PW);
    const p = JSON.parse(decodeURIComponent(r.cookie!));
    const { hmacHex } = await import('@/test-utils/auth-cookie');
    expect(p.signature).toBe(
      await hmacHex(`v2|boss|${p.sv}|${p.iat}|${p.exp}`, TEST_SESSION_SECRET)
    );
  });
});

describe('F2 invite redemption is atomic', () => {
  it('two concurrent redemptions with the same name: exactly one account, one session', async () => {
    const token = await createInvite();
    const redeem = (password: string) =>
      call('POST', 'invite', undefined, { token, username: 'alice', password });
    const [a, b] = await Promise.all([
      redeem('first-pass-1'),
      redeem('second-pass-2'),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 410]);
    const winners = [a, b].filter((r) => authCookie(r.res));
    expect(winners).toHaveLength(1);
    expect(
      d1.query("SELECT * FROM users WHERE username = 'alice'")
    ).toHaveLength(1);
  });
});

describe('F3 lockout backoff', () => {
  it('keeps doubling after locks longer than the 15-minute window', () => {
    let row = null as ReturnType<typeof nextFailure> | null;
    let t = 1_700_000_000_000;
    const locks: number[] = [];
    for (let i = 0; i < 11; i++) {
      row = nextFailure(row, t, 5);
      if (row.locked_until) locks.push((row.locked_until - t) / 60_000);
      t = Math.max(t + 1000, row.locked_until + 1000); // next try right after the lock
    }
    // 9th failure → 16 min; the next ones must reach 32 and 60, not restart
    expect(locks).toEqual([1, 2, 4, 8, 16, 32, 60]);
  });

  it('D1 counters follow the same rule, in one atomic statement per key', async () => {
    const { getAccountStore } = await import('@/lib/account.store');
    const store = getAccountStore()!;
    let row = null as ReturnType<typeof nextFailure> | null;
    let t = 1_700_000_000_000;
    for (let i = 0; i < 12; i++) {
      await store.recordFailure(['user:x|ip:1'], t);
      row = nextFailure(row, t, 5);
      const [db] = d1.query(
        "SELECT failures, last_failure_at, locked_until FROM auth_throttle WHERE throttle_key = 'user:x|ip:1'"
      );
      expect(db).toEqual(row);
      t =
        i === 6
          ? t + WINDOW_MS + row.locked_until
          : Math.max(t + 1000, row.locked_until + 1000);
    }
    const sql = d1.log.filter(
      (q) => q.includes('auth_throttle') && q.startsWith('INSERT')
    );
    expect(sql[0]).toMatch(
      /ON CONFLICT\(throttle_key\) DO UPDATE SET failures = CASE/
    );
    expect(d1.log.some((q) => q.startsWith('SELECT failures'))).toBe(false);
  });
});

describe('F4 invites replace open registration in D1 mode', () => {
  it('register is refused and setAllowRegister cannot open it', async () => {
    const r = await call('POST', 'admin/user', boss, {
      action: 'setAllowRegister',
      allowRegister: true,
    });
    expect(r.status).toBe(400);
    app.config.getConfig().UserConfig.AllowRegister = true;
    const reg = await call('POST', 'register', undefined, {
      username: 'walkin',
      password: '1',
    });
    expect(reg.status).toBe(403);
    expect(d1.query("SELECT * FROM users WHERE username = 'walkin'")).toEqual(
      []
    );
  });
});

describe('F5 no account enumeration', () => {
  it('a member gets the same answer for existing, missing and owner targets', async () => {
    await addUser('uma');
    await addUser('ula');
    const uma = (await login('uma', PW)).cookie!;
    const answers = [];
    for (const target of ['ula', 'ghost', 'boss']) {
      const r = await call('POST', 'admin/user', uma, {
        action: 'ban',
        targetUsername: target,
      });
      answers.push([r.status, r.body]);
    }
    expect(answers[0]).toEqual([403, { error: '权限不足' }]);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('login does the same PBKDF2 work for unknown users, the owner and accounts', async () => {
    await addUser('uma');
    const spy = jest.spyOn(crypto.subtle, 'deriveBits');
    const work = async (u: string, p: string) => {
      spy.mockClear();
      await login(u, p, '203.0.113.200');
      return spy.mock.calls.length;
    };
    const real = await work('uma', 'wrong-pass');
    expect(real).toBe(1);
    expect(await work('nobody-here', 'wrong-pass')).toBe(real);
    expect(await work('boss', 'wrong-pass')).toBe(real);
  });

  it('does not upgrade the legacy hash of a disabled account', async () => {
    const { hmacHex } = await import('@/test-utils/auth-cookie');
    await addUser('old');
    const legacy = await hmacHex('legacy-pw', 'legacy-pw');
    d1.query(
      "UPDATE users SET password_hash = ?, disabled = 1 WHERE username = 'old'",
      [legacy]
    );
    await login('old', 'legacy-pw');
    expect(
      d1.query("SELECT password_hash FROM users WHERE username = 'old'")[0]
        .password_hash
    ).toBe(legacy);
  });
});

describe('F6 lockout per (user, IP); IP only from CF-Connecting-IP', () => {
  it('a friend guessing the owner password locks only their own IP', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await login('boss', 'guess', '203.0.113.66')).status).toBe(401);
    }
    expect((await login('boss', OWNER_PW, '203.0.113.66')).status).toBe(429);
    expect((await login('boss', OWNER_PW, '198.51.100.20')).status).toBe(200);
  });

  it('ignores X-Forwarded-For, so spoofing it does not give fresh counters', async () => {
    await addUser('uma');
    for (let i = 0; i < 5; i++) {
      await login('uma', 'nope', null, app, {
        'x-forwarded-for': `10.9.0.${i}`,
      });
    }
    const r = await login('uma', PW, null, app, {
      'x-forwarded-for': '10.9.0.99',
    });
    expect(r.status).toBe(429);
    const ips = d1.query(
      "SELECT DISTINCT ip FROM login_events WHERE username = 'uma'"
    );
    expect(ips).toEqual([{ ip: 'local' }]);
  });
});

describe('F7 routes verify sessions themselves; admins read fresh state', () => {
  it('user-data routes refuse an unsigned or revoked cookie even without the middleware', async () => {
    const unsigned = encodeAuthCookie({ username: 'boss' });
    for (const path of ['playrecords', 'favorites', 'searchhistory']) {
      expect((await call('GET', path, unsigned)).status).toBe(401);
    }
    await addUser('uma');
    const uma = (await login('uma', PW)).cookie!;
    expect((await call('GET', 'playrecords', uma)).status).toBe(200);
    await call('POST', 'admin/user', boss, {
      action: 'ban',
      targetUsername: 'uma',
    });
    expect((await call('GET', 'playrecords', uma)).status).toBe(401);
    expect(
      (await call('POST', 'migrate', uma, { playRecords: {} })).status
    ).toBe(401);
  });

  it('a demotion made in another isolate stops admin actions at once (no state cache)', async () => {
    await addUser('ann');
    await addUser('uma');
    await call('POST', 'admin/user', boss, {
      action: 'setAdmin',
      targetUsername: 'ann',
    });
    const ann = (await login('ann', PW)).cookie!;
    // warm this isolate's cache with ann as admin
    expect((await call('GET', 'admin/user', ann)).status).toBe(200);
    // another isolate demotes her (direct write, like a different worker)
    d1.query(
      "UPDATE users SET role = 'user', session_version = session_version + 1 WHERE username = 'ann'"
    );
    const r = await call('POST', 'admin/user', ann, {
      action: 'ban',
      targetUsername: 'uma',
    });
    expect(r.status).toBe(401);
    expect(
      d1.query("SELECT disabled FROM users WHERE username = 'uma'")[0].disabled
    ).toBe(0);
  });

  it("a user added by an admin is accepted right away by the admin's isolate", async () => {
    expect((await addUser('neo')).status).toBe(200);
    // neo logs in through another isolate, then the next request lands on
    // the isolate that ran "add" (it had cached "no such user")
    const other = await isolate(d1);
    const neo = (await login('neo', PW, '198.51.100.1', other)).cookie!;
    expect(await passes(neo)).toBe(true);
  });
});

describe('F8 CSRF and destructive endpoints', () => {
  it('refuses cross-site state-changing requests, allows same-origin ones', async () => {
    const mw = (headers: Record<string, string>, method = 'POST') =>
      app.middleware(
        request('/api/admin/user', {
          method,
          cookie: boss,
          body: method === 'GET' ? undefined : {},
          headers,
        })
      );
    expect((await mw({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await mw({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await mw({ 'sec-fetch-site': 'same-site' })).status).toBe(403);
    const loginCsrf = await app.middleware(
      request('/api/login', {
        method: 'POST',
        body: {},
        headers: { origin: 'https://evil.example' },
      })
    );
    expect(loginCsrf.status).toBe(403);
    expect(
      (
        await mw({
          origin: 'http://localhost',
          'sec-fetch-site': 'same-origin',
        })
      ).headers.get('x-middleware-next')
    ).toBe('1');
    // reads stay allowed
    expect(
      (await mw({ origin: 'https://evil.example' }, 'GET')).status
    ).not.toBe(403);
  });

  it('/api/admin/reset has no GET handler', () => {
    expect(app.route('admin/reset').GET).toBeUndefined();
  });

  it('redeeming an invite does not write admin_config', async () => {
    const token = await createInvite();
    const before = d1.query('SELECT config_json FROM admin_config');
    const r = await call('POST', 'invite', undefined, {
      token,
      username: 'mei',
      password: 'friend-pass-1',
    });
    expect(r.status).toBe(200);
    expect(d1.query('SELECT config_json FROM admin_config')).toEqual(before);
  });
});

describe('config is loaded per request, not at module scope (Workers)', () => {
  it('an admin user action keeps custom sources stored in D1', async () => {
    // a stored config with a custom source and a disabled source
    const stored = JSON.parse(JSON.stringify(app.config.getConfig()));
    stored.SourceConfig.push({
      key: 'mine',
      name: 'Mine',
      api: 'https://m.test',
      from: 'custom',
      disabled: false,
    });
    stored.SourceConfig[0].disabled = true;
    d1.query(
      'INSERT OR REPLACE INTO admin_config (id, config_json) VALUES (1, ?)',
      [JSON.stringify(stored)]
    );

    // a new isolate whose module-scope D1 access fails, as on Workers
    const fresh = await loadApp(
      'cloudflare-d1',
      { USERNAME: 'boss', PASSWORD: OWNER_PW },
      {
        beforeLoad: (a) => {
          a.d1 = d1;
          mockCtx.mockImplementation(() => {
            throw new Error('Disallowed operation called within global scope');
          });
        },
      }
    );
    mockCtx.mockReset();
    mockCtx.mockReturnValue({ env: { moontv_db: d1 } });
    await call(
      'POST',
      'admin/user',
      boss,
      { action: 'add', targetUsername: 'uma', targetPassword: PW },
      {},
      fresh
    );
    const r = await call(
      'POST',
      'admin/user',
      boss,
      { action: 'ban', targetUsername: 'uma' },
      {},
      fresh
    );
    expect(r.status).toBe(200);

    const after = JSON.parse(
      d1.query('SELECT config_json FROM admin_config')[0].config_json
    );
    expect(after.SourceConfig.find((s: any) => s.key === 'mine')).toBeDefined();
    expect(after.SourceConfig[0].disabled).toBe(true);
  });
});

describe('F10 history and throttle hygiene', () => {
  it("a new account with a deleted user's name does not see the old login history", async () => {
    await addUser('uma');
    await login('uma', 'wrong-1', '192.0.2.77');
    await call('POST', 'admin/user', boss, {
      action: 'delete',
      targetUsername: 'uma',
    });
    const t = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(t + 1000);
    await addUser('uma');
    const uma = (await login('uma', PW, '198.51.100.9')).cookie!;
    const me = await call('GET', 'account', uma);
    expect(me.body.recentLogins.map((e: any) => e.ip)).not.toContain(
      '192.0.2.77'
    );
  });

  it('prunes unlocked throttle rows outside the window on successful logins', async () => {
    d1.query("INSERT INTO auth_throttle VALUES ('user:gone|ip:1', 3, 1000, 0)");
    await login('boss', OWNER_PW);
    expect(
      d1.query(
        "SELECT * FROM auth_throttle WHERE throttle_key = 'user:gone|ip:1'"
      )
    ).toEqual([]);
  });
});

describe('F11 input bounds, owner name, logout, redirects', () => {
  it('bounds password and username lengths', async () => {
    const long = 'x'.repeat(257);
    expect((await login('boss', long)).status).toBe(400);
    expect((await login('u'.repeat(65), 'whatever-1')).status).toBe(400);
    expect(
      (
        await call('POST', 'admin/user', boss, {
          action: 'add',
          targetUsername: 'neo',
          targetPassword: long,
        })
      ).status
    ).toBe(400);
    expect(
      (
        await call('POST', 'admin/user', boss, {
          action: 'add',
          targetUsername: 'neo',
          targetPassword: { length: 10 },
        })
      ).status
    ).toBe(400);
    const token = await createInvite();
    expect(
      (
        await call('POST', 'invite', undefined, {
          token,
          username: 'neo',
          password: long,
        })
      ).status
    ).toBe(400);
  });

  it('the owner name is protected regardless of case and width', async () => {
    for (const name of ['BOSS', 'Boss', 'ｂｏｓｓ']) {
      const token = await createInvite();
      const r = await call('POST', 'invite', undefined, {
        token,
        username: name,
        password: 'friend-pass-1',
      });
      expect(r.status).toBe(409);
      expect((await addUser(name)).status).toBe(400);
    }
  });

  it('logout revokes the session on the server, for users and the owner', async () => {
    await addUser('uma');
    const uma = (await login('uma', PW)).cookie!;
    await call('POST', 'logout', uma);
    expect(await passes(uma)).toBe(false);

    const owner = (await login('boss', OWNER_PW)).cookie!;
    expect(await passes(owner)).toBe(true);
    await call('POST', 'logout', owner);
    expect(await passes(owner, await isolate(d1))).toBe(false);
    expect((await login('boss', OWNER_PW)).status).toBe(200);
  });

  it('invite status is asked by POST; there is no GET with the token in the URL', () => {
    expect(app.route('invite').GET).toBeUndefined();
  });

  it('the invite page declares referrer "no-referrer" (meta tag)', async () => {
    const { metadata } = await import('@/app/invite/layout');
    expect(metadata.referrer).toBe('no-referrer');
  });

  it('invite pages are served with Referrer-Policy: no-referrer', async () => {
    const res = await app.middleware(request('/invite/abc'));
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('login redirects only to same-site paths', () => {
    expect(safeRedirect('/play?id=1')).toBe('/play?id=1');
    for (const bad of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      '',
      null,
    ]) {
      expect(safeRedirect(bad)).toBe('/');
    }
  });
});
