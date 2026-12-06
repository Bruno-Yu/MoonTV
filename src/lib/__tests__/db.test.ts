/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// DbManager is what every API route calls. It owns the "<source>+<id>" key
// format shared with the browser client and the favorites toggle rule.
import { flush, restoreEnvAfterEach, withEnv } from '@/test-utils/env';
import { FakeRedis } from '@/test-utils/fake-redis';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);

type DbModule = typeof import('@/lib/db');

restoreEnvAfterEach();
let redis: FakeRedis;
let mod: DbModule;
beforeEach(async () => {
  redis = new FakeRedis();
  (global as any).__MOONTV_REDIS_CLIENT__ = redis;
  mod = withEnv(
    { NEXT_PUBLIC_STORAGE_TYPE: 'redis' },
    () => require('@/lib/db') as DbModule
  );
  await flush();
});
afterEach(() => {
  delete (global as any).__MOONTV_REDIS_CLIENT__;
});

const fav = {
  title: 't',
  source_name: 's',
  cover: '',
  total_episodes: 1,
  save_time: 1,
};

it('generateStorageKey joins source and id with "+"', () => {
  expect(mod.generateStorageKey('bfzy', '123')).toBe('bfzy+123');
});

it('saves and reads records under the <source>+<id> key', async () => {
  const rec = { ...fav, index: 1, play_time: 0, total_time: 0 };
  await mod.db.savePlayRecord('alice', 'bfzy', '1', rec);
  expect(redis.strings.has('u:alice:pr:bfzy+1')).toBe(true);
  expect(await mod.db.getPlayRecord('alice', 'bfzy', '1')).toEqual(rec);
  expect(await mod.db.getAllPlayRecords('alice')).toEqual({ 'bfzy+1': rec });
  await mod.db.deletePlayRecord('alice', 'bfzy', '1');
  expect(await mod.db.getAllPlayRecords('alice')).toEqual({});
});

it('toggleFavorite adds, then removes, and needs data to add', async () => {
  await expect(mod.db.toggleFavorite('alice', 'a', '1')).rejects.toThrow(
    'Favorite data is required'
  );
  await expect(mod.db.toggleFavorite('alice', 'a', '1', fav)).resolves.toBe(
    true
  );
  expect(await mod.db.isFavorited('alice', 'a', '1')).toBe(true);
  expect(await mod.db.getAllFavorites('alice')).toEqual({ 'a+1': fav });
  await expect(mod.db.toggleFavorite('alice', 'a', '1')).resolves.toBe(false);
  expect(await mod.db.isFavorited('alice', 'a', '1')).toBe(false);
});

it('delegates users, search history and admin config to the adapter', async () => {
  await mod.db.registerUser('bob', 'pw');
  expect(await mod.db.checkUserExist('bob')).toBe(true);
  expect(await mod.db.verifyUser('bob', 'pw')).toBe(true);
  expect(await mod.db.getAllUsers()).toEqual(['bob']);

  await mod.db.addSearchHistory('bob', 'x');
  expect(await mod.db.getSearchHistory('bob')).toEqual(['x']);
  await mod.db.deleteSearchHistory('bob');
  expect(await mod.db.getSearchHistory('bob')).toEqual([]);

  const cfg = { SiteConfig: {}, UserConfig: {}, SourceConfig: [] } as any;
  await mod.db.saveAdminConfig(cfg);
  expect(await mod.db.getAdminConfig()).toEqual(cfg);
});

it('getStorage returns one shared adapter per storage type', () => {
  expect(mod.getStorage()).toBe(mod.getStorage());
  expect(mod.getStorage().constructor.name).toBe('RedisStorage');

  const d1 = withEnv(
    { NEXT_PUBLIC_STORAGE_TYPE: 'cloudflare-d1' },
    () => require('@/lib/db') as DbModule
  );
  expect(d1.getStorage().constructor.name).toBe('D1Storage');

  const local = withEnv(
    { NEXT_PUBLIC_STORAGE_TYPE: 'localstorage' },
    () => require('@/lib/db') as DbModule
  );
  expect(local.getStorage()).toBeNull();
});
