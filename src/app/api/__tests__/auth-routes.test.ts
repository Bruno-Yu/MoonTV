/**
 * @jest-environment node
 */
// Login, registration and logout end to end: the cookie a route sets must be
// the cookie the middleware accepts on the next request, in both modes.
import { NextRequest } from 'next/server';

import { App, cleanupApp, loadApp } from '@/test-utils/app';
import {
  encodeAuthCookie,
  hmacHex,
  request,
  TEST_SESSION_SECRET,
  userCookie,
} from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  cleanupApp();
});

const post = (app: App, path: string, body: unknown) =>
  app.route(path).POST(request(`/api/${path}`, { method: 'POST', body }));

/**
 * The auth cookie exactly as the browser would send it back, plus its
 * attributes. The route sets one cookie per response.
 */
function authCookie(res: Response) {
  const header = res.headers.get('set-cookie') ?? '';
  const m = header.match(/^auth=([^;]*)(.*)$/);
  return m ? { value: m[1], attrs: m[2].toLowerCase() } : null;
}

/** The JSON payload: Next encodes the already URI-encoded value once more. */
const payload = (value: string) =>
  JSON.parse(decodeURIComponent(decodeURIComponent(value)));

const passes = async (app: App, cookie: string, path = '/') =>
  (await app.middleware(request(path, { cookie }))).headers.get(
    'x-middleware-next'
  ) === '1';

describe('localstorage mode', () => {
  it('without PASSWORD, login succeeds and clears any auth cookie', async () => {
    const app = await loadApp('localstorage', { PASSWORD: undefined });
    const res = await post(app, 'login', {});
    expect(await res.json()).toEqual({ ok: true });
    expect(authCookie(res)?.value).toBe('');
  });

  describe('with PASSWORD', () => {
    let app: App;
    beforeEach(async () => {
      app = await loadApp('localstorage', { PASSWORD: 'pw1' });
    });

    it('issues an HttpOnly, Secure, SameSite=Strict cookie the middleware accepts', async () => {
      const res = await post(app, 'login', { password: 'pw1' });
      const c = authCookie(res)!;

      expect(res.status).toBe(200);
      expect(c.attrs).toContain('httponly');
      expect(c.attrs).toContain('secure');
      expect(c.attrs).toContain('samesite=strict');
      const data = payload(c.value);
      expect(data.password).toBeUndefined();
      expect(data.signature).toBe(await hmacHex('pw1', 'pw1'));
      expect(await passes(app, c.value)).toBe(true);
    });

    it('rejects a wrong password (401) and a missing one (400)', async () => {
      const wrong = await post(app, 'login', { password: 'nope' });
      expect(wrong.status).toBe(401);
      expect(authCookie(wrong)).toBeNull();
      expect((await post(app, 'login', {})).status).toBe(400);
      expect((await post(app, 'login', { password: 1 })).status).toBe(400);
    });

    it('returns 500 for a body that is not JSON', async () => {
      const req = new NextRequest('http://localhost/api/login', {
        method: 'POST',
        body: '{',
      });
      expect((await app.route('login').POST(req)).status).toBe(500);
    });

    it('refuses registration', async () => {
      const res = await post(app, 'register', { username: 'a', password: 'b' });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('当前模式不支持注册');
    });

    it('/api/auth/me reports a signed-in user only with a valid signature', async () => {
      const me = async (cookie?: string) =>
        (
          await app.route('auth/me').GET(request('/api/auth/me', { cookie }))
        ).json();
      expect(await me()).toEqual({ authenticated: false });
      expect(await me(encodeAuthCookie({}))).toEqual({ authenticated: false });
      // forged or stale signatures are not "signed in"
      expect(await me(encodeAuthCookie({ signature: 'x' }))).toEqual({
        authenticated: false,
      });
      expect(
        await me(encodeAuthCookie({ signature: await hmacHex('old', 'old') }))
      ).toEqual({ authenticated: false });
      // the cookie /api/login issues
      const login = await post(app, 'login', { password: 'pw1' });
      expect(await me(authCookie(login)!.value)).toEqual({
        authenticated: true,
        username: 'user',
        role: 'user',
      });
    });
  });
});

describe('database mode', () => {
  const env = {
    USERNAME: 'boss',
    PASSWORD: 'site-secret',
    NEXT_PUBLIC_ENABLE_REGISTER: 'true',
  };
  let app: App;
  beforeEach(async () => {
    app = await loadApp('redis', env);
  });

  it('logs the owner in with USERNAME/PASSWORD and the middleware accepts the cookie', async () => {
    const res = await post(app, 'login', {
      username: 'boss',
      password: 'site-secret',
    });
    const c = authCookie(res)!;
    expect(res.status).toBe(200);
    const p = payload(c.value);
    // v2 session: signed over user, session version, issue and expiry time
    expect(p).toMatchObject({ v: 2, username: 'boss', sv: 0 });
    expect(p.signature).toBe(
      await hmacHex(`v2|boss|0|${p.iat}|${p.exp}`, TEST_SESSION_SECRET)
    );
    expect(p.exp - p.iat).toBe(3 * 24 * 3600_000);
    expect(await passes(app, c.value, '/api/favorites')).toBe(true);
  });

  it('rejects the owner name with a wrong password without checking the DB', async () => {
    const res = await post(app, 'login', { username: 'boss', password: 'x' });
    expect(res.status).toBe(401);
  });

  it('registers a user, who can then log in; the cookie is accepted', async () => {
    const reg = await post(app, 'register', {
      username: 'alice',
      password: 'a-pass',
    });
    expect(reg.status).toBe(200);
    expect(await passes(app, authCookie(reg)!.value, '/api/favorites')).toBe(
      true
    );
    expect(app.config.getConfig().UserConfig.Users).toContainEqual({
      username: 'alice',
      role: 'user',
    });
    const saved = JSON.parse(app.redis!.strings.get('admin:config')!);
    expect(saved.UserConfig.Users).toContainEqual({
      username: 'alice',
      role: 'user',
    });

    const ok = await post(app, 'login', {
      username: 'alice',
      password: 'a-pass',
    });
    expect(ok.status).toBe(200);
    expect(
      (await post(app, 'login', { username: 'alice', password: 'bad' })).status
    ).toBe(401);
    expect(
      (await post(app, 'login', { username: 'ghost', password: 'x' })).status
    ).toBe(401);
  });

  // Regression (F3, fixed 2026-12-06): /api/register set the auth cookie
  // without HttpOnly/Secure while /api/login set both.
  it('register sets the same HttpOnly/Secure cookie as login', async () => {
    const reg = await post(app, 'register', { username: 'al', password: 'p' });
    expect(authCookie(reg)!.attrs).toContain('httponly');
    expect(authCookie(reg)!.attrs).toContain('secure');
  });

  it('refuses duplicate, owner-name and incomplete registrations', async () => {
    await post(app, 'register', { username: 'alice', password: 'p' });
    const dup = await post(app, 'register', {
      username: 'alice',
      password: 'p',
    });
    expect(dup.status).toBe(400);
    expect((await dup.json()).error).toBe('用户已存在');
    expect(
      (await post(app, 'register', { username: 'boss', password: 'p' })).status
    ).toBe(400);
    expect((await post(app, 'register', { username: 'x' })).status).toBe(400);
    expect((await post(app, 'register', { password: 'p' })).status).toBe(400);
  });

  it('refuses registration when it is turned off', async () => {
    const cfg = app.config.getConfig();
    cfg.UserConfig.AllowRegister = false;
    app.redis!.strings.set('admin:config', JSON.stringify(cfg));
    const res = await post(app, 'register', { username: 'a', password: 'b' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('当前未开放注册');
  });

  it('refuses login for a banned user even with the right password', async () => {
    await post(app, 'register', { username: 'alice', password: 'p' });
    app.config
      .getConfig()
      .UserConfig.Users.find((u) => u.username === 'alice')!.banned = true;
    const res = await post(app, 'login', { username: 'alice', password: 'p' });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('用户被封禁');
  });

  it('validates login fields and reports storage failures as 500', async () => {
    expect((await post(app, 'login', { password: 'p' })).status).toBe(400);
    expect((await post(app, 'login', { username: 'a' })).status).toBe(400);
    app.redis!.get = async () => {
      throw new Error('WRONGTYPE');
    };
    expect(
      (await post(app, 'login', { username: 'a', password: 'p' })).status
    ).toBe(500);
  });

  it('/api/auth/me reports owner, admin and user roles for signed cookies', async () => {
    app.config.getConfig().UserConfig.Users.push({
      username: 'ann',
      role: 'admin',
    });
    const me = async (cookie: string) =>
      (
        await app.route('auth/me').GET(request('/api/auth/me', { cookie }))
      ).json();
    expect(await me(await userCookie('boss'))).toEqual({
      authenticated: true,
      username: 'boss',
      role: 'owner',
    });
    expect((await me(await userCookie('ann'))).role).toBe('admin');
    expect((await me(await userCookie('someone'))).role).toBe('user');
  });

  // Regression (R4, fixed 2026-12-06): /api/auth/me skips the middleware
  // login check and used to trust any cookie, so auth={"username":"boss",
  // "signature":"x"} revealed that "boss" is the owner and which users are
  // admins. Forged, wrongly-signed and unsigned cookies must all be refused.
  it('/api/auth/me refuses forged cookies, so roles cannot be enumerated', async () => {
    app.config.getConfig().UserConfig.Users.push({
      username: 'ann',
      role: 'admin',
    });
    const me = async (cookie: string) =>
      (
        await app.route('auth/me').GET(request('/api/auth/me', { cookie }))
      ).json();
    for (const cookie of [
      encodeAuthCookie({ username: 'boss', signature: 'x' }),
      encodeAuthCookie({ username: 'ann', signature: 'ab'.repeat(32) }),
      encodeAuthCookie({ username: 'boss' }),
      encodeAuthCookie({ signature: await hmacHex('boss', 'site-secret') }),
      await userCookie('boss', 'another-secret'),
    ]) {
      expect(await me(cookie)).toEqual({ authenticated: false });
    }
    // a valid signature for one user cannot be reused for another
    const real = JSON.parse(decodeURIComponent(await userCookie('uma')));
    expect(await me(encodeAuthCookie({ ...real, username: 'boss' }))).toEqual({
      authenticated: false,
    });
  });

  it('/api/auth/me accepts the cookie /api/login issues', async () => {
    const res = await post(app, 'login', {
      username: 'boss',
      password: 'site-secret',
    });
    const body = await (
      await app
        .route('auth/me')
        .GET(request('/api/auth/me', { cookie: authCookie(res)!.value }))
    ).json();
    expect(body).toEqual({
      authenticated: true,
      username: 'boss',
      role: 'owner',
    });
  });
});

describe('POST /api/logout', () => {
  it('expires the auth cookie', async () => {
    const app = await loadApp('localstorage');
    const res = await app.route('logout').POST(request('/api/logout'));
    expect(await res.json()).toEqual({ ok: true });
    const header = res.headers.get('set-cookie')!;
    expect(header).toMatch(/^auth=;/);
    expect(header).toMatch(/Expires=Thu, 01 Jan 1970/i);
  });
});
