/**
 * @jest-environment node
 */
// Favorites, play records and search history through their API routes, run
// against both server backends (Redis and Cloudflare D1 on real SQLite).
// The routes verify the session cookie themselves (signature, expiry and, in
// D1 mode, that the account exists with the same session version) instead
// of trusting the middleware alone.
import { App, cleanupApp, loadApp } from '@/test-utils/app';
import {
  request,
  TEST_SESSION_SECRET,
  userCookie,
} from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';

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
  mockCtx.mockReset();
});

const SECRET = 'site-secret';

async function load(storage: 'redis' | 'cloudflare-d1') {
  const app = await loadApp(
    storage,
    { USERNAME: 'boss', PASSWORD: SECRET },
    {
      beforeLoad: (app) => {
        if (app.d1) mockCtx.mockReturnValue({ env: { moontv_db: app.d1 } });
      },
    }
  );
  // D1 mode only accepts cookies of existing accounts
  app.d1?.query(
    "INSERT INTO users (username, password_hash, created_at) VALUES ('alice', 'x', 1), ('bob', 'x', 1)"
  );
  return app;
}

const rec = (index: number) => ({
  title: '庆余年',
  source_name: '暴风',
  cover: 'c.jpg',
  index,
  total_episodes: 46,
  play_time: 125,
  total_time: 2700,
  save_time: 1700000000000,
});
const fav = {
  title: '庆余年',
  source_name: '暴风',
  cover: 'c.jpg',
  total_episodes: 46,
  save_time: 1700000000000,
};

describe.each(['redis', 'cloudflare-d1'] as const)('%s backend', (storage) => {
  let app: App;
  let alice: string;
  let bob: string;
  beforeEach(async () => {
    app = await load(storage);
    alice = await userCookie('alice', TEST_SESSION_SECRET);
    bob = await userCookie('bob', TEST_SESSION_SECRET);
  });

  const call = async (
    path: string,
    method: 'GET' | 'POST' | 'DELETE',
    cookie: string | undefined,
    url = `/api/${path}`,
    body?: unknown
  ) => {
    const res = await app
      .route(path)
      [method](request(url, { method, cookie, body }));
    return { status: res.status, body: await res.json() };
  };

  describe('/api/playrecords', () => {
    it('saves, lists and deletes records per user', async () => {
      expect(
        await call('playrecords', 'POST', alice, undefined, {
          key: 'bfzy+1',
          record: rec(3),
        })
      ).toEqual({ status: 200, body: { success: true } });
      await call('playrecords', 'POST', alice, undefined, {
        key: 'bfzy+2',
        record: rec(1),
      });
      await call('playrecords', 'POST', bob, undefined, {
        key: 'bfzy+1',
        record: rec(9),
      });

      expect((await call('playrecords', 'GET', alice)).body).toEqual({
        'bfzy+1': rec(3),
        'bfzy+2': rec(1),
      });

      await call(
        'playrecords',
        'DELETE',
        alice,
        '/api/playrecords?key=bfzy%2B1'
      );
      expect(
        Object.keys((await call('playrecords', 'GET', alice)).body)
      ).toEqual(['bfzy+2']);

      await call('playrecords', 'DELETE', alice);
      expect((await call('playrecords', 'GET', alice)).body).toEqual({});
      expect((await call('playrecords', 'GET', bob)).body).toEqual({
        'bfzy+1': rec(9),
      });
    });

    it('stores only the known record fields', async () => {
      await call('playrecords', 'POST', alice, undefined, {
        key: 'a+1',
        record: { ...rec(2), user_id: 'bob', extra: 'x' },
      });
      expect((await call('playrecords', 'GET', alice)).body['a+1']).toEqual(
        rec(2)
      );
    });

    it.each([
      [{ record: rec(1) }, 'Missing key or record'],
      [{ key: 'a+1' }, 'Missing key or record'],
      [{ key: 'a+1', record: { ...rec(1), title: '' } }, 'Invalid record data'],
      [{ key: 'a+1', record: { ...rec(1), index: 0 } }, 'Invalid record data'],
      [{ key: 'no-plus', record: rec(1) }, 'Invalid key format'],
    ])('rejects %j', async (body, error) => {
      expect(await call('playrecords', 'POST', alice, undefined, body)).toEqual(
        { status: 400, body: { error } }
      );
    });
  });

  describe('/api/favorites', () => {
    it('saves, reads one, lists and deletes favorites', async () => {
      const { save_time, ...noTime } = fav;
      jest.spyOn(Date, 'now').mockReturnValue(save_time);
      await call('favorites', 'POST', alice, undefined, {
        key: 'a+1',
        favorite: noTime,
      });
      await call('favorites', 'POST', alice, undefined, {
        key: 'a+2',
        favorite: fav,
      });

      expect(
        (await call('favorites', 'GET', alice, '/api/favorites?key=a%2B1')).body
      ).toEqual(fav);
      expect(
        (await call('favorites', 'GET', alice, '/api/favorites?key=a%2B9')).body
      ).toBeNull();
      expect(
        Object.keys((await call('favorites', 'GET', alice)).body).sort()
      ).toEqual(['a+1', 'a+2']);
      expect((await call('favorites', 'GET', bob)).body).toEqual({});

      await call('favorites', 'DELETE', alice, '/api/favorites?key=a%2B1');
      expect(Object.keys((await call('favorites', 'GET', alice)).body)).toEqual(
        ['a+2']
      );
      await call('favorites', 'DELETE', alice);
      expect((await call('favorites', 'GET', alice)).body).toEqual({});
    });

    it.each([
      [{ favorite: fav }, 'Missing key or favorite'],
      [
        { key: 'a+1', favorite: { ...fav, source_name: '' } },
        'Invalid favorite data',
      ],
      [{ key: '+1', favorite: fav }, 'Invalid key format'],
    ])('rejects %j', async (body, error) => {
      expect(await call('favorites', 'POST', alice, undefined, body)).toEqual({
        status: 400,
        body: { error },
      });
    });

    it('rejects malformed keys on GET and DELETE', async () => {
      expect(
        (await call('favorites', 'GET', alice, '/api/favorites?key=x')).status
      ).toBe(400);
      expect(
        (await call('favorites', 'DELETE', alice, '/api/favorites?key=x'))
          .status
      ).toBe(400);
      expect(
        (await call('playrecords', 'DELETE', alice, '/api/playrecords?key=x'))
          .status
      ).toBe(400);
    });
  });

  describe('/api/searchhistory', () => {
    it('adds trimmed keywords newest-first and deletes one or all', async () => {
      let t = 1_000;
      jest.spyOn(Date, 'now').mockImplementation(() => (t += 1));
      await call('searchhistory', 'POST', alice, undefined, {
        keyword: ' 海贼王 ',
      });
      const after = await call('searchhistory', 'POST', alice, undefined, {
        keyword: '三体',
      });
      expect(after.body).toEqual(['三体', '海贼王']);

      await call(
        'searchhistory',
        'DELETE',
        alice,
        `/api/searchhistory?keyword=${encodeURIComponent('三体')}`
      );
      expect((await call('searchhistory', 'GET', alice)).body).toEqual([
        '海贼王',
      ]);
      await call('searchhistory', 'DELETE', alice);
      expect((await call('searchhistory', 'GET', alice)).body).toEqual([]);
    });

    it('requires a keyword', async () => {
      expect(
        (
          await call('searchhistory', 'POST', alice, undefined, {
            keyword: ' ',
          })
        ).status
      ).toBe(400);
    });
  });

  it.each([
    ['favorites', 'GET'],
    ['favorites', 'POST'],
    ['favorites', 'DELETE'],
    ['playrecords', 'GET'],
    ['playrecords', 'POST'],
    ['playrecords', 'DELETE'],
    ['searchhistory', 'GET'],
    ['searchhistory', 'POST'],
    ['searchhistory', 'DELETE'],
  ] as const)('%s %s without a user → 401', async (path, method) => {
    expect(
      (
        await call(
          path,
          method,
          undefined,
          undefined,
          method === 'POST' ? {} : undefined
        )
      ).status
    ).toBe(401);
  });
});

describe('storage failures', () => {
  it('turn into 500 instead of crashing', async () => {
    const app = await load('redis');
    const cookie = await userCookie('alice', TEST_SESSION_SECRET);
    const boom = async () => {
      throw new Error('WRONGTYPE');
    };
    Object.assign(app.redis!, {
      keys: boom,
      set: boom,
      lRange: boom,
      lRem: boom,
      del: boom,
    });

    const cases: [string, 'GET' | 'POST' | 'DELETE', unknown?][] = [
      ['favorites', 'GET'],
      ['favorites', 'POST', { key: 'a+1', favorite: fav }],
      ['favorites', 'DELETE'],
      ['playrecords', 'GET'],
      ['playrecords', 'POST', { key: 'a+1', record: rec(1) }],
      ['playrecords', 'DELETE'],
      ['searchhistory', 'GET'],
      ['searchhistory', 'POST', { keyword: 'x' }],
      ['searchhistory', 'DELETE'],
    ];
    for (const [path, method, body] of cases) {
      const res = await app
        .route(path)
        [method](request(`/api/${path}`, { method, cookie, body }));
      expect([path, method, res.status]).toEqual([path, method, 500]);
    }
  });
});

describe('POST /api/migrate (localStorage → D1)', () => {
  it('imports records, favorites and history (newest stays first) and reports counts', async () => {
    const app = await load('cloudflare-d1');
    const cookie = await userCookie('alice', TEST_SESSION_SECRET);
    let t = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => (t += 1));

    const res = await app.route('migrate').POST(
      request('/api/migrate', {
        method: 'POST',
        cookie,
        body: {
          playRecords: { 'a+1': rec(2), 'a+2': rec(5) },
          favorites: { 'a+1': fav },
          searchHistory: ['newest', 'older', 'oldest'],
        },
      })
    );

    expect(await res.json()).toEqual({
      imported: { playRecords: 2, favorites: 1, searchHistory: 3 },
    });
    const get = async (path: string) =>
      (await app.route(path).GET(request(`/api/${path}`, { cookie }))).json();
    expect(await get('playrecords')).toEqual({ 'a+1': rec(2), 'a+2': rec(5) });
    expect(await get('favorites')).toEqual({ 'a+1': fav });
    expect(await get('searchhistory')).toEqual(['newest', 'older', 'oldest']);
  });

  it('is idempotent', async () => {
    const app = await load('cloudflare-d1');
    const cookie = await userCookie('alice', TEST_SESSION_SECRET);
    const body = { playRecords: { 'a+1': rec(2) } };
    for (let i = 0; i < 2; i++) {
      await app
        .route('migrate')
        .POST(request('/api/migrate', { method: 'POST', cookie, body }));
    }
    expect(app.d1!.query('SELECT COUNT(*) AS n FROM play_records')[0].n).toBe(
      1
    );
  });

  it('needs a user and a JSON body', async () => {
    const app = await load('cloudflare-d1');
    const migrate = app.route('migrate').POST;
    expect((await migrate(request('/api/migrate', { body: {} }))).status).toBe(
      401
    );
    const cookie = await userCookie('alice', TEST_SESSION_SECRET);
    expect(
      (
        await migrate(
          request('/api/migrate', { method: 'POST', cookie, body: '{' })
        )
      ).status
    ).toBe(400);
  });
});

describe('GET /api/d1-health', () => {
  const health = async (app: App) =>
    (await app.route('d1-health').GET(request('/api/d1-health'))).json();

  it('reports not_d1_mode outside D1', async () => {
    expect(await health(await load('redis'))).toEqual({
      connected: false,
      reason: 'not_d1_mode',
    });
  });

  it('reports connected, a missing binding, or an error', async () => {
    const app = await load('cloudflare-d1');
    expect(await health(app)).toEqual({ connected: true });

    mockCtx.mockReturnValue({ env: {} });
    expect(await health(app)).toMatchObject({
      connected: false,
      reason: 'binding_missing',
    });

    mockCtx.mockImplementation(() => {
      throw new Error('no context');
    });
    expect(await health(app)).toMatchObject({
      connected: false,
      reason: 'error',
    });
  });
});
