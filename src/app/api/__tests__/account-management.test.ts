/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Account management in production mode (D1), through the real routes:
//  - the authorization matrix is enforced by the server for every action
//  - each action has the documented effect (reset, disable, delete, ...)
//  - invites: single use, expiring, revocable, stored hashed
//  - self-service password change and login history
import { App, cleanupApp, loadApp } from '@/test-utils/app';
import {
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
const PW = 'popcorn-42';

async function isolate(d1: SqliteD1): Promise<App> {
  return loadApp(
    'cloudflare-d1',
    { USERNAME: 'boss', PASSWORD: SECRET },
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
  return m ? decodeURIComponent(m[1]) : null;
}

let d1: SqliteD1;
let app: App;

/** Invite status is asked with POST so the token stays out of URLs/logs. */
async function inviteStatus(token: string): Promise<string> {
  const res = await app
    .route('invite')
    .POST(
      request('/api/invite', {
        method: 'POST',
        body: { action: 'status', token },
      })
    );
  return (await res.json()).status;
}
/** cookies issued by /api/login, per user */
const jar: Record<string, string> = {};

async function call(
  method: 'GET' | 'POST',
  path: string,
  cookie: string | undefined,
  body?: unknown,
  headers: Record<string, string> = {}
) {
  const route = path.split('?')[0];
  const res = await app
    .route(route)
    [method](request(`/api/${path}`, { method, cookie, body, headers }));
  return { status: res.status, body: await res.json(), res };
}

async function login(username: string, password: string, ip = '198.51.100.1') {
  const res = await app.route('login').POST(
    request('/api/login', {
      method: 'POST',
      body: { username, password },
      headers: { 'cf-connecting-ip': ip, 'user-agent': 'TestAgent/1.0' },
    })
  );
  return { status: res.status, cookie: authCookie(res) };
}

const passes = async (cookie: string) =>
  (await app.middleware(request('/api/favorites', { cookie }))).headers.get(
    'x-middleware-next'
  ) === '1';

/** owner + admins ann, adam + users uma, ula, all logged in */
async function seed() {
  d1 = await createSqliteD1();
  app = await isolate(d1);
  jar.boss = await userCookie('boss', TEST_SESSION_SECRET);
  for (const u of ['ann', 'adam', 'uma', 'ula']) {
    const r = await call('POST', 'admin/user', jar.boss, {
      action: 'add',
      targetUsername: u,
      targetPassword: PW,
    });
    expect(r.status).toBe(200);
  }
  for (const u of ['ann', 'adam']) {
    await call('POST', 'admin/user', jar.boss, {
      action: 'setAdmin',
      targetUsername: u,
    });
  }
  for (const u of ['ann', 'adam', 'uma', 'ula']) {
    jar[u] = (await login(u, PW)).cookie!;
  }
}

const userRow = (u: string) =>
  d1.query('SELECT * FROM users WHERE username = ?', [u])[0];

describe('authorization matrix through /api/admin/user', () => {
  // actor → target → expected outcome per action.
  // 'ok' = done; 'no-op' = allowed but nothing to change (400); 403 = refused.
  const ACTIONS = [
    'resetPassword',
    'ban',
    'unban',
    'delete',
    'setAdmin',
    'cancelAdmin',
    'forceSignOut',
  ] as const;
  type Outcome = 'ok' | 'no-op' | 403 | 400;
  const allow = (target: 'admin' | 'user'): Record<string, Outcome> => ({
    resetPassword: 'ok',
    ban: 'ok',
    unban: 'ok',
    delete: 'ok',
    setAdmin: target === 'admin' ? 'no-op' : 'ok',
    cancelAdmin: target === 'admin' ? 'ok' : 'no-op',
    forceSignOut: 'ok',
  });
  const all = (o: Outcome) =>
    Object.fromEntries(ACTIONS.map((a) => [a, o])) as Record<string, Outcome>;

  const CASES: [string, string, Record<string, Outcome>][] = [
    ['boss', 'boss', all(403)], // owner is untouchable, even by itself
    ['boss', 'adam', allow('admin')],
    ['boss', 'uma', allow('user')],
    ['ann', 'boss', all(403)],
    ['ann', 'ann', all(400)], // not on yourself
    ['ann', 'adam', all(403)], // admins cannot touch other admins
    [
      'ann',
      'uma',
      { ...allow('user'), setAdmin: 403, cancelAdmin: 403 }, // roles: owner only
    ],
    ['uma', 'boss', all(403)],
    ['uma', 'adam', all(403)],
    ['uma', 'ula', all(403)],
  ];

  describe.each(CASES)('%s → %s', (actor, target, expected) => {
    beforeEach(seed);
    it.each(ACTIONS)('%s', async (action) => {
      const before = userRow(target);
      const r = await call('POST', 'admin/user', jar[actor], {
        action,
        targetUsername: target,
      });
      const want = expected[action];
      if (want === 'ok') {
        expect([r.status, r.body.ok]).toEqual([200, true]);
      } else if (want === 'no-op') {
        expect(r.status).toBe(400);
      } else {
        expect(r.status).toBe(want);
        // and nothing changed in the database
        expect(userRow(target)).toEqual(before);
      }
    });
  });

  it('GET lists accounts with role, status, creation and last login; users get 403', async () => {
    await seed();
    await call('POST', 'admin/user', jar.boss, {
      action: 'ban',
      targetUsername: 'ula',
    });
    const r = await call('GET', 'admin/user', jar.ann);
    expect(r.status).toBe(200);
    expect(r.body.role).toBe('admin');
    const byName = Object.fromEntries(
      r.body.users.map((u: any) => [u.username, u])
    );
    expect(byName.boss.role).toBe('owner');
    expect(byName.ann).toMatchObject({ role: 'admin', disabled: false });
    expect(byName.ula).toMatchObject({ role: 'user', disabled: true });
    expect(byName.uma.createdAt).toBeGreaterThan(0);
    expect(byName.uma.lastLoginAt).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/pbkdf2|password_hash/);
    expect((await call('GET', 'admin/user', jar.uma)).status).toBe(403);
    expect((await call('GET', 'admin/user', undefined)).status).toBe(401);
  });
});

describe('effects of admin actions', () => {
  beforeEach(seed);

  it('reset password: shows a one-time password, the old one and old sessions stop working', async () => {
    const r = await call('POST', 'admin/user', jar.ann, {
      action: 'resetPassword',
      targetUsername: 'uma',
    });
    expect(r.body.password).toMatch(/^[\w-]{16}$/);
    expect(JSON.stringify(userRow('uma'))).not.toContain(r.body.password);
    expect(await passes(jar.uma)).toBe(false);
    expect((await login('uma', PW)).status).toBe(401);
    expect((await login('uma', r.body.password)).status).toBe(200);
  });

  it('force sign-out ends sessions but keeps the password', async () => {
    await call('POST', 'admin/user', jar.ann, {
      action: 'forceSignOut',
      targetUsername: 'uma',
    });
    expect(await passes(jar.uma)).toBe(false);
    expect(await passes(jar.ula)).toBe(true);
    expect((await login('uma', PW)).status).toBe(200);
  });

  it('delete removes the account with its play records, favorites and search history', async () => {
    for (const [t, cols] of [
      [
        'play_records',
        "(rec_key, username, title, source_name, save_time) VALUES ('s+1', 'uma', 't', 's', 1)",
      ],
      [
        'favorites',
        "(fav_key, username, title, source_name, save_time) VALUES ('s+1', 'uma', 't', 's', 1)",
      ],
      [
        'search_history',
        "(username, keyword, created_at) VALUES ('uma', 'k', 1)",
      ],
      [
        'play_records',
        "(rec_key, username, title, source_name, save_time) VALUES ('s+1', 'ula', 't', 's', 1)",
      ],
    ]) {
      d1.query(`INSERT INTO ${t} ${cols}`);
    }
    const r = await call('POST', 'admin/user', jar.boss, {
      action: 'delete',
      targetUsername: 'uma',
    });
    expect(r.status).toBe(200);
    expect(userRow('uma')).toBeUndefined();
    for (const t of ['play_records', 'favorites', 'search_history']) {
      expect(d1.query(`SELECT * FROM ${t} WHERE username = 'uma'`)).toEqual([]);
    }
    expect(
      d1.query("SELECT * FROM play_records WHERE username = 'ula'")
    ).toHaveLength(1);
    expect(await passes(jar.uma)).toBe(false);
    expect((await login('uma', PW)).status).toBe(401);
    expect(
      app.config
        .getConfig()
        .UserConfig.Users.some((u: any) => u.username === 'uma')
    ).toBe(false);
  });

  it('rejects weak passwords and odd usernames when adding a user', async () => {
    const add = (targetUsername: string, targetPassword: string) =>
      call('POST', 'admin/user', jar.boss, {
        action: 'add',
        targetUsername,
        targetPassword,
      });
    expect((await add('neo', 'short')).status).toBe(400);
    expect((await add('a b', PW)).status).toBe(400);
    expect((await add('boss', PW)).body.error).toBe('用户已存在');
    expect((await add('小明', PW)).status).toBe(200);
  });
});

describe('invites', () => {
  beforeEach(seed);

  const create = async (who: string, body: Record<string, unknown> = {}) =>
    call('POST', 'admin/invites', jar[who], { action: 'create', ...body });
  const tokenOf = (url: string) => url.split('/invite/')[1];
  const redeem = (
    token: string,
    username: string,
    password = 'friend-pass-1'
  ) => call('POST', 'invite', undefined, { token, username, password });

  it('owner and admins create invites (7 days by default); users cannot', async () => {
    const t0 = Date.now();
    const r = await create('ann', { note: '給小美' });
    expect(r.status).toBe(200);
    expect(r.body.url).toMatch(/^http:\/\/localhost\/invite\/[\w-]{43}$/);
    expect(r.body.expiresAt - t0).toBeGreaterThanOrEqual(7 * 864e5 - 1000);
    expect(r.body.expiresAt - t0).toBeLessThanOrEqual(7 * 864e5 + 1000);
    expect((await create('boss', { days: 1 })).status).toBe(200);
    expect((await create('boss', { days: 99 })).status).toBe(400);
    expect((await create('uma')).status).toBe(403);
    expect((await create('nobody')).status).toBe(401);
  });

  it('stores only the token hash', async () => {
    const { body } = await create('boss');
    const token = tokenOf(body.url);
    const rows = d1.query('SELECT * FROM invites');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
    const list = await call('GET', 'admin/invites', jar.boss);
    expect(JSON.stringify(list.body)).not.toContain(token);
  });

  it('a friend signs up with it, is logged in, and has separate history', async () => {
    const { body } = await create('boss', { note: 'Mei' });
    const token = tokenOf(body.url);
    expect(await inviteStatus(token)).toBe('active');

    const r = await redeem(token, 'mei');
    expect(r.status).toBe(200);
    const cookie = authCookie(r.res)!;
    expect(await passes(cookie)).toBe(true);
    expect(userRow('mei')).toMatchObject({ role: 'user', disabled: 0 });
    expect(userRow('mei').password_hash).toMatch(/^pbkdf2-sha256\$/);

    // separate play records: the owner's are not hers
    await app.route('playrecords').POST(
      request('/api/playrecords', {
        method: 'POST',
        cookie: jar.boss,
        body: {
          key: 'src+1',
          record: {
            title: 'Owner show',
            source_name: 's',
            cover: '',
            index: 1,
            total_episodes: 1,
            play_time: 1,
            total_time: 2,
            save_time: 1,
          },
        },
      })
    );
    const mine = await (
      await app
        .route('playrecords')
        .GET(request('/api/playrecords', { cookie }))
    ).json();
    expect(mine).toEqual({});
    const owners = await (
      await app
        .route('playrecords')
        .GET(request('/api/playrecords', { cookie: jar.boss }))
    ).json();
    expect(Object.keys(owners)).toEqual(['src+1']);

    const list = await call('GET', 'admin/invites', jar.boss);
    expect(list.body.invites[0]).toMatchObject({
      status: 'used',
      usedBy: 'mei',
      note: 'Mei',
      createdBy: 'boss',
    });
  });

  it('cannot be used twice, even concurrently', async () => {
    const token = tokenOf((await create('boss')).body.url);
    const [a, b] = await Promise.all([
      redeem(token, 'first'),
      redeem(token, 'second'),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 410]);
    expect((await redeem(token, 'third')).status).toBe(410);
    expect(
      d1.query(
        "SELECT username FROM users WHERE username IN ('first','second','third')"
      )
    ).toHaveLength(1);
    expect(await inviteStatus(token)).toBe('used');
  });

  it('expires', async () => {
    const token = tokenOf((await create('boss', { days: 1 })).body.url);
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 864e5 + 1);
    expect(await inviteStatus(token)).toBe('expired');
    expect((await redeem(token, 'late')).status).toBe(410);
    expect(userRow('late')).toBeUndefined();
  });

  it('can be revoked while unused, not after use', async () => {
    const c1 = await create('ann');
    const r = await call('POST', 'admin/invites', jar.ann, {
      action: 'revoke',
      id: c1.body.id,
    });
    expect(r.status).toBe(200);
    expect((await redeem(tokenOf(c1.body.url), 'nope')).status).toBe(410);
    expect(await inviteStatus(tokenOf(c1.body.url))).toBe('revoked');

    const c2 = await create('boss');
    await redeem(tokenOf(c2.body.url), 'kept');
    expect(
      (
        await call('POST', 'admin/invites', jar.boss, {
          action: 'revoke',
          id: c2.body.id,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await call('POST', 'admin/invites', jar.uma, {
          action: 'revoke',
          id: c2.body.id,
        })
      ).status
    ).toBe(403);
    expect(userRow('kept')).toBeDefined();
  });

  it('refuses taken names, bad input and unknown tokens, leaving the invite usable', async () => {
    const token = tokenOf((await create('boss')).body.url);
    expect((await redeem(token, 'uma')).status).toBe(409);
    expect((await redeem(token, 'boss')).status).toBe(409);
    expect((await redeem(token, 'x')).status).toBe(400);
    expect((await redeem(token, 'okname', 'short')).status).toBe(400);
    expect((await redeem('not-a-token', 'okname')).status).toBe(410);
    expect(await inviteStatus('nope')).toBe('invalid');
    expect((await redeem(token, 'okname')).status).toBe(200);
  });

  it('leaves registration closed', async () => {
    const r = await app.route('register').POST(
      request('/api/register', {
        method: 'POST',
        body: { username: 'walkin', password: PW },
      })
    );
    expect(r.status).toBe(403); // D1 mode: invites only
  });
});

describe('own account', () => {
  beforeEach(seed);

  it('changing the password needs the current one; other devices are signed out', async () => {
    const other = (await login('uma', PW)).cookie!;
    const change = (currentPassword: string, newPassword: string) =>
      call('POST', 'account/password', jar.uma, {
        currentPassword,
        newPassword,
      });

    expect((await change('wrong', 'new-pass-99')).status).toBe(403);
    expect((await change(PW, 'short')).status).toBe(400);
    const r = await change(PW, 'new-pass-99');
    expect(r.status).toBe(200);
    const renewed = authCookie(r.res)!;
    expect(await passes(renewed)).toBe(true); // this device stays in
    expect(await passes(other)).toBe(false); // the other one is out
    expect((await login('uma', PW)).status).toBe(401);
    expect((await login('uma', 'new-pass-99')).status).toBe(200);
  });

  it('wrong current passwords count toward the lockout', async () => {
    for (let i = 0; i < 5; i++) {
      await call('POST', 'account/password', jar.uma, {
        currentPassword: 'x' + i,
        newPassword: 'new-pass-99',
      });
    }
    expect(
      (
        await call('POST', 'account/password', jar.uma, {
          currentPassword: PW,
          newPassword: 'new-pass-99',
        })
      ).status
    ).toBe(429);
  });

  it('the owner cannot change the env password here', async () => {
    const r = await call('POST', 'account/password', jar.boss, {
      currentPassword: SECRET,
      newPassword: 'whatever-1',
    });
    expect(r.status).toBe(400);
  });

  it('shows own profile and recent logins only', async () => {
    await login('uma', 'bad', '203.0.113.5');
    await login('ula', PW);
    const r = await call('GET', 'account', jar.uma);
    expect(r.body).toMatchObject({
      username: 'uma',
      role: 'user',
      canChangePassword: true,
    });
    expect(r.body.recentLogins.every((e: any) => e.username === 'uma')).toBe(
      true
    );
    expect(r.body.recentLogins[0]).toMatchObject({
      success: false,
      reason: 'bad_password',
      ip: '203.0.113.5',
      userAgent: 'TestAgent/1.0',
    });
  });
});

describe('login history', () => {
  beforeEach(seed);

  it('records successes and failures with IP and user agent; the owner sees all, admins do not', async () => {
    await login('ula', 'nope', '192.0.2.44');
    const r = await call('GET', 'admin/logins', jar.boss);
    expect(r.status).toBe(200);
    expect(r.body.events[0]).toMatchObject({
      username: 'ula',
      success: false,
      reason: 'bad_password',
      ip: '192.0.2.44',
      userAgent: 'TestAgent/1.0',
    });
    expect(
      r.body.events
        .filter((e: any) => e.success)
        .map((e: any) => e.username)
        .sort()
    ).toEqual(['adam', 'ann', 'ula', 'uma']);
    const filtered = await call('GET', 'admin/logins?username=uma', jar.boss);
    expect(filtered.body.events.every((e: any) => e.username === 'uma')).toBe(
      true
    );
    expect((await call('GET', 'admin/logins', jar.ann)).status).toBe(403);
    expect((await call('GET', 'admin/logins', jar.uma)).status).toBe(403);
  });

  it('keeps 90 days: older rows are pruned on the next successful login', async () => {
    const old = Date.now() - 91 * 864e5;
    d1.query(
      "INSERT INTO login_events (username, at, success) VALUES ('uma', ?, 1)",
      [old]
    );
    d1.query(
      "INSERT INTO login_events (username, at, success) VALUES ('uma', ?, 1)",
      [Date.now() - 89 * 864e5]
    );
    await login('uma', PW);
    const ats = d1
      .query("SELECT at FROM login_events WHERE username = 'uma'")
      .map((r) => r.at);
    expect(ats).not.toContain(old);
    expect(ats.length).toBe(3); // seed login + 89-day-old + this one
  });

  it('records lockouts', async () => {
    for (let i = 0; i < 6; i++) await login('ula', 'nope', '10.1.0.1');
    const reasons = d1
      .query(
        "SELECT reason FROM login_events WHERE username = 'ula' ORDER BY id"
      )
      .map((r) => r.reason);
    expect(reasons.slice(-2)).toEqual(['bad_password', 'locked']);
  });
});

describe('without D1 (redis mode)', () => {
  it('D1-only account features refuse clearly instead of half-working', async () => {
    app = await loadApp('redis', { USERNAME: 'boss', PASSWORD: SECRET });
    const boss = await userCookie('boss', TEST_SESSION_SECRET);
    expect(
      (await call('POST', 'admin/invites', boss, { action: 'create' })).status
    ).toBe(400);
    expect((await call('GET', 'admin/invites', boss)).status).toBe(400);
    expect((await call('GET', 'admin/logins', boss)).status).toBe(400);
    expect(
      (
        await call('POST', 'invite', undefined, {
          action: 'status',
          token: 'x',
        })
      ).status
    ).toBe(400);
    expect(
      (await call('POST', 'invite', undefined, { token: 'x' })).status
    ).toBe(400);
    for (const action of ['resetPassword', 'delete', 'forceSignOut']) {
      expect(
        (
          await call('POST', 'admin/user', boss, {
            action,
            targetUsername: 'x',
          })
        ).status
      ).toBe(400);
    }
    const me = await call('GET', 'account', boss);
    expect(me.body).toMatchObject({
      username: 'boss',
      role: 'owner',
      canChangePassword: false,
      recentLogins: [],
    });
    expect((await call('POST', 'account/password', boss, {})).status).toBe(400);
    expect((await call('GET', 'admin/user', boss)).body.users[0]).toMatchObject(
      { username: 'boss', role: 'owner' }
    );
  });
});

describe('when D1 fails', () => {
  it('account APIs answer 500 or 503 without leaking details', async () => {
    await seed();
    mockCtx.mockReturnValue({
      env: {
        moontv_db: {
          prepare: () => {
            throw new Error('D1 down');
          },
          batch: () => Promise.reject(new Error('D1 down')),
        },
      },
    });
    const fresh = await loadApp('cloudflare-d1', {
      USERNAME: 'boss',
      PASSWORD: SECRET,
    });
    app = fresh;
    const boss = await userCookie('boss', TEST_SESSION_SECRET);
    for (const [m, p, b] of [
      ['GET', 'admin/invites', undefined],
      ['POST', 'admin/invites', { action: 'create' }],
      ['GET', 'admin/logins', undefined],
      ['POST', 'invite', { action: 'status', token: 'x' }],
      ['GET', 'account', undefined],
    ] as const) {
      const r = await call(m, p, boss, b);
      expect(r.status).toBe(500);
      expect(JSON.stringify(r.body)).not.toContain('D1 down');
    }
    const mw = await fresh.middleware(
      request('/api/favorites', { cookie: jar.uma })
    );
    expect(mw.status).toBe(503);
  });
});
