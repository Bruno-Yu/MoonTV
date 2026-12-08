/**
 * @jest-environment node
 */
// The middleware is the only gate in front of pages and user-data APIs. It
// must accept exactly the cookies /api/login signs, keep public APIs public,
// and rate-limit login, public APIs and admin APIs per client IP.
import fs from 'fs';
import type { NextRequest } from 'next/server';
import path from 'path';

import { generateApiToken } from '@/lib/auth';

import {
  encodeAuthCookie,
  hmacHex,
  request,
  TEST_SESSION_SECRET,
  userCookie,
} from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach, withEnv } from '@/test-utils/env';

type MW = (req: NextRequest) => Promise<Response>;

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

// A fresh module per load also resets the in-memory rate-limit counters.
const load = (env: Record<string, string | undefined>) =>
  withEnv(
    { API_SECRET: undefined, SESSION_SECRET: TEST_SESSION_SECRET, ...env },
    () => {
      return require('@/middleware').middleware as MW;
    }
  );

const passed = (res: Response) => res.headers.get('x-middleware-next') === '1';

describe('localstorage mode', () => {
  it('lets everything through when PASSWORD is not set', async () => {
    const mw = load({
      NEXT_PUBLIC_STORAGE_TYPE: 'localstorage',
      PASSWORD: undefined,
    });
    expect(passed(await mw(request('/play?id=1')))).toBe(true);
    expect(passed(await mw(request('/api/favorites')))).toBe(true);
  });

  describe('with PASSWORD', () => {
    const env = { NEXT_PUBLIC_STORAGE_TYPE: 'localstorage', PASSWORD: 'pw1' };

    it('redirects pages to /login with the original path and query', async () => {
      const res = await load(env)(request('/play?source=a&id=1'));
      expect(res.status).toBe(307);
      const loc = new URL(res.headers.get('location') as string);
      expect(loc.pathname).toBe('/login');
      expect(loc.searchParams.get('redirect')).toBe('/play?source=a&id=1');
    });

    it('answers API calls with 401 JSON instead of a redirect', async () => {
      const res = await load(env)(
        request('/api/playrecords', { method: 'POST', body: {} })
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Unauthorized' });
    });

    it('accepts the cookie /api/login issues: HMAC(PASSWORD, PASSWORD)', async () => {
      const cookie = encodeAuthCookie({
        signature: await hmacHex('pw1', 'pw1'),
      });
      expect(passed(await load(env)(request('/', { cookie })))).toBe(true);
    });

    it('rejects a cookie signed with a previous password', async () => {
      const cookie = encodeAuthCookie({
        signature: await hmacHex('old', 'old'),
      });
      expect((await load(env)(request('/', { cookie }))).status).toBe(307);
    });

    it('rejects a cookie without a signature or with garbage', async () => {
      const mw = load(env);
      for (const cookie of [
        encodeAuthCookie({ password: 'pw1' }),
        encodeAuthCookie({ signature: 'zz' }),
        'not-json',
      ]) {
        expect((await mw(request('/', { cookie }))).status).toBe(307);
      }
    });
  });
});

describe('database mode', () => {
  const env = { NEXT_PUBLIC_STORAGE_TYPE: 'redis', PASSWORD: 'site-secret' };

  it('accepts a session signed with the session secret', async () => {
    const cookie = await userCookie('alice');
    expect(passed(await load(env)(request('/api/favorites', { cookie })))).toBe(
      true
    );
  });

  // F1 (review 2026-12-08): the key used to be PASSWORD, so any friend could
  // brute-force the owner's password offline from their own cookie.
  it('rejects a session signed with the owner PASSWORD', async () => {
    const cookie = await userCookie('boss', 'site-secret');
    expect(
      (await load(env)(request('/api/favorites', { cookie }))).status
    ).toBe(401);
  });

  it('rejects a username whose signature belongs to someone else', async () => {
    const real = JSON.parse(
      decodeURIComponent(await userCookie('alice'))
    );
    const forged = encodeAuthCookie({ ...real, username: 'boss' });
    expect(
      (await load(env)(request('/api/favorites', { cookie: forged }))).status
    ).toBe(401);
  });

  it('rejects a signature made with another secret, or a missing username', async () => {
    const mw = load(env);
    const wrong = await userCookie('alice', 'other');
    expect(
      (await mw(request('/api/favorites', { cookie: wrong }))).status
    ).toBe(401);
    const noUser = encodeAuthCookie({
      signature: await hmacHex('alice', 'site-secret'),
    });
    expect((await mw(request('/', { cookie: noUser }))).status).toBe(307);
  });

  it('limits admin APIs to 60 requests per minute per IP', async () => {
    const mw = load(env);
    const cookie = await userCookie('boss');
    const call = (ip: string) =>
      mw(
        request('/api/admin/config', {
          cookie,
          headers: { 'cf-connecting-ip': ip },
        })
      );
    for (let i = 0; i < 60; i++) {
      expect(passed(await call('1.1.1.1'))).toBe(true);
    }
    const blocked = await call('1.1.1.1');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(passed(await call('2.2.2.2'))).toBe(true);
  });
});

describe('public paths', () => {
  const env = { NEXT_PUBLIC_STORAGE_TYPE: 'redis', PASSWORD: 'site-secret' };

  it.each([
    '/login',
    '/api/search?q=x',
    '/api/search/one?q=x&resourceId=a',
    '/api/search/resources',
    '/api/detail?id=1&source=a',
    '/api/douban?type=tv&tag=x',
    '/api/image-proxy?url=x',
    '/api/server-config',
    '/api/auth/me',
    '/api/register',
    '/api/logout',
    '/manifest.json',
    '/icons/icon-192.png',
    // The service worker and its offline page are fetched before login.
    '/sw.js?v=abc',
    '/offline.html',
    // Invite sign-up: the friend has no account yet; the token is the secret.
    '/invite',
    '/api/invite?token=abc',
  ])('%s needs no login', async (path) => {
    expect(passed(await load(env)(request(path)))).toBe(true);
  });

  it('serves invite links /invite/<token> from the static /invite page', async () => {
    const res = await load(env)(request('/invite/abc_DEF-123'));
    expect(res.headers.get('x-middleware-rewrite')).toBe(
      'http://localhost/invite'
    );
  });

  it('protects pages and user-data APIs', async () => {
    const mw = load(env);
    expect((await mw(request('/'))).status).toBe(307);
    expect((await mw(request('/api/favorites'))).status).toBe(401);
    expect((await mw(request('/api/playrecords'))).status).toBe(401);
    expect((await mw(request('/api/admin/config'))).status).toBe(401);
  });

  // Regression (F1, fixed 2026-12-06): public paths were matched with
  // startsWith('/api/search'), which also matched '/api/searchhistory'. That
  // route trusts the username in the cookie, so anyone could read, add or
  // clear any user's search history with auth={"username":"<victim>"}.
  it.each(['/api/searchhistory', '/api/searchhistory?keyword=x'])(
    '%s requires login',
    async (path) => {
      const res = await load(env)(request(path));
      expect(res.status).toBe(401);
    }
  );

  it.each([
    ['/api/searchX', 401],
    ['/api/detailed', 401],
    ['/api/doubanX', 401],
    ['/api/image-proxyX', 401],
    ['/api/registerX', 401],
    ['/api/auth/meX', 401],
    ['/loginX', 307],
    ['/api/inviteX', 401],
    ['/inviteX', 307],
  ])('%s is not public just because it shares a prefix', async (path, code) => {
    expect((await load(env)(request(path))).status).toBe(code);
  });

  // Every API route that is not deliberately public must refuse both no
  // cookie and a forged (unsigned) cookie. The route list comes from the
  // filesystem, so a new route is protected by default or fails here.
  const PUBLIC_API = new Set([
    'search',
    'search/one',
    'search/resources',
    'detail',
    'douban',
    'image-proxy',
    'server-config',
    'auth/me',
    'register',
    'logout',
    'login',
    'invite',
  ]);
  function apiRoutes(dir = path.join(process.cwd(), 'src/app/api'), base = '') {
    const out: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name === '__tests__') continue;
      const rel = base ? `${base}/${e.name}` : e.name;
      if (fs.existsSync(path.join(dir, e.name, 'route.ts'))) out.push(rel);
      out.push(...apiRoutes(path.join(dir, e.name), rel));
    }
    return out;
  }
  const protectedRoutes = apiRoutes().filter((r) => !PUBLIC_API.has(r));

  it('finds the protected API routes', () => {
    expect(protectedRoutes).toEqual(
      expect.arrayContaining([
        'favorites',
        'playrecords',
        'searchhistory',
        'migrate',
        'admin/user',
        'admin/invites',
        'admin/logins',
        'account',
        'account/password',
      ])
    );
  });

  it.each(protectedRoutes)(
    '/api/%s rejects missing and forged cookies',
    async (route) => {
      const mw = load(env);
      const forged = encodeAuthCookie({
        username: 'boss',
        signature: 'ab'.repeat(32),
      });
      expect((await mw(request(`/api/${route}`))).status).toBe(401);
      expect(
        (await mw(request(`/api/${route}`, { cookie: forged }))).status
      ).toBe(401);
      expect(
        (
          await mw(
            request(`/api/${route}`, {
              cookie: encodeAuthCookie({ username: 'boss' }),
            })
          )
        ).status
      ).toBe(401);
    }
  );

  it('limits login attempts to 5 per minute per client IP', async () => {
    const mw = load(env);
    const login = (headers: Record<string, string>) =>
      mw(request('/api/login', { method: 'POST', body: {}, headers }));
    for (let i = 0; i < 5; i++) {
      // the IP comes from cf-connecting-ip even if X-Forwarded-For changes
      expect(
        passed(
          await login({
            'cf-connecting-ip': '9.9.9.9',
            'x-forwarded-for': `10.0.0.${i}`,
          })
        )
      ).toBe(true);
    }
    expect((await login({ 'cf-connecting-ip': '9.9.9.9' })).status).toBe(429);
    expect(passed(await login({ 'x-forwarded-for': '8.8.8.8, 1.1.1.1' }))).toBe(
      true
    );
  });

  it('limits public APIs to 60 requests per minute per IP', async () => {
    const mw = load(env);
    const call = () =>
      mw(request('/api/search?q=x', { headers: { 'x-real-ip': '7.7.7.7' } }));
    for (let i = 0; i < 60; i++) expect(passed(await call())).toBe(true);
    expect((await call()).status).toBe(429);
  });

  describe('with API_SECRET', () => {
    const secretEnv = { ...env, API_SECRET: 'api-secret' };
    const loadWithSecret = () =>
      withEnv(secretEnv, () => require('@/middleware').middleware as MW);

    it('requires a valid X-API-Token on public APIs', async () => {
      const mw = loadWithSecret();
      expect((await mw(request('/api/search?q=x'))).status).toBe(401);
      expect(
        (
          await mw(
            request('/api/search?q=x', { headers: { 'X-API-Token': 'bad' } })
          )
        ).status
      ).toBe(401);
      const token = await generateApiToken();
      expect(
        passed(
          await mw(
            request('/api/search?q=x', { headers: { 'X-API-Token': token } })
          )
        )
      ).toBe(true);
    });

    it('accepts tokens up to 5 minutes old and rejects older ones', async () => {
      const mw = loadWithSecret();
      const now = Date.now();
      const tokenAt = async (msAgo: number) => {
        const spy = jest.spyOn(Date, 'now').mockReturnValue(now - msAgo);
        const t = await generateApiToken();
        spy.mockRestore();
        return t;
      };
      const ok = await tokenAt(5 * 60_000);
      const stale = await tokenAt(7 * 60_000);
      jest.spyOn(Date, 'now').mockReturnValue(now);
      const call = (t: string) =>
        mw(request('/api/detail?id=1', { headers: { 'X-API-Token': t } }));
      expect(passed(await call(ok))).toBe(true);
      expect((await call(stale)).status).toBe(401);
    });

    it('does not require the token on non-API public paths', async () => {
      const mw = loadWithSecret();
      expect(passed(await mw(request('/api/server-config')))).toBe(true);
    });
  });
});
