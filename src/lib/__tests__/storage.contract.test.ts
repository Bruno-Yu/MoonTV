/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Both server storage adapters must behave the same through IStorage, because
// the API routes do not know which one is configured. The same contract runs
// against RedisStorage (in-memory client) and D1Storage (real SQLite).
import { D1Storage } from '@/lib/d1.db';
import { RedisStorage } from '@/lib/redis.db';
import { IStorage } from '@/lib/types';

import { FakeRedis } from '@/test-utils/fake-redis';
import { createSqliteD1, SqliteD1 } from '@/test-utils/sqlite-d1';

const mockGetRequestContext = jest.fn();
jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: () => mockGetRequestContext() }),
  { virtual: true }
);

const record = (n: number) => ({
  title: `剧${n}`,
  source_name: 'S',
  cover: `c${n}`,
  index: n,
  total_episodes: 20,
  play_time: 10.5 * n,
  total_time: 2400,
  save_time: 1700000000000 + n,
});
const fav = (n: number) => ({
  title: `剧${n}`,
  source_name: 'S',
  cover: `c${n}`,
  total_episodes: 20,
  save_time: 1700000000000 + n,
});

type Make = () => Promise<IStorage>;

const adapters: [string, Make][] = [
  [
    'RedisStorage',
    async () => {
      (global as any).__MOONTV_REDIS_CLIENT__ = new FakeRedis();
      return new RedisStorage();
    },
  ],
  [
    'D1Storage',
    async () => {
      const d1 = await createSqliteD1();
      mockGetRequestContext.mockReturnValue({ env: { moontv_db: d1 } });
      // schema creation is cached per module; load a fresh module per test
      let Ctor!: typeof D1Storage;
      jest.isolateModules(() => {
        Ctor = require('@/lib/d1.db').D1Storage;
      });
      return new Ctor();
    },
  ],
];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe.each(adapters)('%s', (_name, make) => {
  let s: IStorage;
  beforeEach(async () => {
    s = await make();
  });

  it('stores, reads back and deletes play records per user', async () => {
    await s.setPlayRecord('alice', 'bfzy+1', record(1));
    await s.setPlayRecord('alice', 'bfzy+2', record(2));
    await s.setPlayRecord('bob', 'bfzy+1', record(9));

    expect(await s.getPlayRecord('alice', 'bfzy+1')).toEqual(record(1));
    expect(await s.getAllPlayRecords('alice')).toEqual({
      'bfzy+1': record(1),
      'bfzy+2': record(2),
    });
    expect(await s.getPlayRecord('alice', 'nope+1')).toBeNull();

    await s.setPlayRecord('alice', 'bfzy+1', record(5));
    expect((await s.getPlayRecord('alice', 'bfzy+1'))?.index).toBe(5);

    await s.deletePlayRecord('alice', 'bfzy+1');
    expect(Object.keys(await s.getAllPlayRecords('alice'))).toEqual(['bfzy+2']);
    expect(await s.getPlayRecord('bob', 'bfzy+1')).toEqual(record(9));
  });

  it('stores, reads back and deletes favorites per user', async () => {
    await s.setFavorite('alice', 'a+1', fav(1));
    await s.setFavorite('bob', 'a+2', fav(2));

    expect(await s.getFavorite('alice', 'a+1')).toEqual(fav(1));
    expect(await s.getAllFavorites('alice')).toEqual({ 'a+1': fav(1) });
    expect(await s.getAllFavorites('nobody')).toEqual({});

    await s.deleteFavorite('alice', 'a+1');
    expect(await s.getFavorite('alice', 'a+1')).toBeNull();
    expect(await s.getFavorite('bob', 'a+2')).toEqual(fav(2));
  });

  it('registers and verifies users', async () => {
    expect(await s.checkUserExist('alice')).toBe(false);
    await s.registerUser('alice', 'secret');

    expect(await s.checkUserExist('alice')).toBe(true);
    expect(await s.verifyUser('alice', 'secret')).toBe(true);
    expect(await s.verifyUser('alice', 'wrong')).toBe(false);
    expect(await s.verifyUser('ghost', 'secret')).toBe(false);
    expect(await s.getAllUsers()).toEqual(['alice']);
  });

  it('keeps search history newest-first, de-duplicated, at most 20', async () => {
    let t = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => (t += 1));
    for (let i = 1; i <= 22; i++) await s.addSearchHistory('alice', `k${i}`);
    await s.addSearchHistory('alice', 'k10');
    await s.addSearchHistory('bob', 'other');

    const h = await s.getSearchHistory('alice');
    expect(h).toHaveLength(20);
    expect(h[0]).toBe('k10');
    expect(h[1]).toBe('k22');
    expect(h.filter((k) => k === 'k10')).toHaveLength(1);
    expect(h).not.toContain('k1');

    await s.deleteSearchHistory('alice', 'k22');
    expect(await s.getSearchHistory('alice')).not.toContain('k22');

    await s.deleteSearchHistory('alice');
    expect(await s.getSearchHistory('alice')).toEqual([]);
    expect(await s.getSearchHistory('bob')).toEqual(['other']);
  });

  it('stores the admin config as a whole', async () => {
    expect(await s.getAdminConfig()).toBeNull();
    const cfg = {
      SiteConfig: { SiteName: 'X' },
      UserConfig: { AllowRegister: false, Users: [] },
      SourceConfig: [],
    } as any;
    await s.setAdminConfig(cfg);
    expect(await s.getAdminConfig()).toEqual(cfg);
    await s.setAdminConfig({ ...cfg, SiteConfig: { SiteName: 'Y' } });
    expect((await s.getAdminConfig())?.SiteConfig.SiteName).toBe('Y');
  });
});

describe('D1Storage specifics', () => {
  let d1: SqliteD1;
  let s: IStorage;
  beforeEach(async () => {
    s = await adapters[1][1]();
    d1 = mockGetRequestContext().env.moontv_db;
  });

  it('never stores the plain password', async () => {
    await s.registerUser('alice', 'secret');
    const [row] = d1.query('SELECT password_hash FROM users');
    // salted PBKDF2-SHA256 with the parameters stored alongside
    expect(row.password_hash).toMatch(
      /^pbkdf2-sha256\$100000\$[\w-]{22}\$[\w-]{43}$/
    );
    expect(row.password_hash).not.toContain('secret');
  });

  it('creates the schema once per isolate', async () => {
    await s.getAllUsers();
    await s.getAllUsers();
    expect(
      d1.log.filter((q) => q.startsWith('CREATE TABLE IF NOT EXISTS users'))
    ).toHaveLength(1);
  });

  // Regression (F4, fixed 2026-12-06): history was ordered by created_at
  // (ms) only, so searches saved in the same millisecond (e.g. /api/migrate
  // importing a list) tied and the newest was not first. id breaks the tie.
  it('keeps newest-first order for searches in the same millisecond', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(5_000);
    await s.addSearchHistory('alice', 'old');
    await s.addSearchHistory('alice', 'new');
    expect(await s.getSearchHistory('alice')).toEqual(['new', 'old']);
  });

  it('degrades to empty results when the D1 binding is missing', async () => {
    mockGetRequestContext.mockReturnValue({ env: {} });
    let Ctor!: typeof D1Storage;
    jest.isolateModules(() => {
      Ctor = require('@/lib/d1.db').D1Storage;
    });
    const noDb = new Ctor();
    await noDb.setPlayRecord('a', 'k', record(1));
    expect(await noDb.getAllPlayRecords('a')).toEqual({});
    expect(await noDb.getPlayRecord('a', 'k')).toBeNull();
    expect(await noDb.verifyUser('a', 'b')).toBe(false);
    expect(await noDb.getAdminConfig()).toBeNull();
    expect(await noDb.getSearchHistory('a')).toEqual([]);
  });

  it('swallows query errors and returns safe defaults (pages keep working)', async () => {
    await s.getAllUsers(); // schema created
    const broken = {
      ...d1,
      prepare: () => {
        throw new Error('D1_ERROR');
      },
      batch: async () => {
        throw new Error('D1_ERROR');
      },
    };
    mockGetRequestContext.mockReturnValue({ env: { moontv_db: broken } });

    await expect(s.setPlayRecord('a', 'k', record(1))).resolves.toBeUndefined();
    await expect(s.deletePlayRecord('a', 'k')).resolves.toBeUndefined();
    await expect(s.setFavorite('a', 'k', fav(1))).resolves.toBeUndefined();
    await expect(s.deleteFavorite('a', 'k')).resolves.toBeUndefined();
    await expect(s.addSearchHistory('a', 'x')).resolves.toBeUndefined();
    await expect(s.deleteSearchHistory('a')).resolves.toBeUndefined();
    await expect(s.deleteSearchHistory('a', 'x')).resolves.toBeUndefined();
    await expect(s.registerUser('a', 'b')).resolves.toBeUndefined();
    await expect(s.setAdminConfig({} as any)).resolves.toBeUndefined();
    expect(await s.getPlayRecord('a', 'k')).toBeNull();
    expect(await s.getAllPlayRecords('a')).toEqual({});
    expect(await s.getFavorite('a', 'k')).toBeNull();
    expect(await s.getAllFavorites('a')).toEqual({});
    expect(await s.getSearchHistory('a')).toEqual([]);
    expect(await s.verifyUser('a', 'b')).toBe(false);
    expect(await s.checkUserExist('a')).toBe(false);
    expect(await s.getAllUsers()).toEqual([]);
    expect(await s.getAdminConfig()).toBeNull();
  });

  it('degrades to empty results when getRequestContext throws (local dev)', async () => {
    mockGetRequestContext.mockImplementation(() => {
      throw new Error('not on Cloudflare');
    });
    let Ctor!: typeof D1Storage;
    jest.isolateModules(() => {
      Ctor = require('@/lib/d1.db').D1Storage;
    });
    expect(await new Ctor().getAllFavorites('a')).toEqual({});
    mockGetRequestContext.mockReset();
  });
});

describe('RedisStorage specifics', () => {
  it('retries connection errors and then succeeds', async () => {
    jest.useFakeTimers();
    const r = new FakeRedis();
    let fails = 1;
    const realGet = r.get.bind(r);
    r.get = jest.fn(async (k: string) => {
      if (fails-- > 0) throw new Error('Connection reset');
      return realGet(k);
    });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    (global as any).__MOONTV_REDIS_CLIENT__ = r;
    const s = new RedisStorage();

    const p = s.getFavorite('a', 'k');
    // let the first attempt fail, then skip the 1s back-off
    await Promise.resolve();
    jest.advanceTimersByTime(1000);
    await expect(p).resolves.toBeNull();
    expect(r.get).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  it('does not retry other errors', async () => {
    const r = new FakeRedis();
    r.get = jest.fn(async () => {
      throw new Error('WRONGTYPE');
    });
    (global as any).__MOONTV_REDIS_CLIENT__ = r;
    await expect(new RedisStorage().getFavorite('a', 'k')).rejects.toThrow(
      'WRONGTYPE'
    );
    expect(r.get).toHaveBeenCalledTimes(1);
  });
});
