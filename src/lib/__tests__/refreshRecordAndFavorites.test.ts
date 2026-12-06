/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// The hourly job keeps "total episodes" on play records and favorites in step
// with the sources, so "更新至 N 集" badges stay correct. It must only write
// when the count actually changed and must never wipe progress fields.
import { flush, restoreEnvAfterEach, withEnv } from '@/test-utils/env';
import { FakeRedis } from '@/test-utils/fake-redis';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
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
  delete (global as any).__MOONTV_REDIS_CLIENT__;
});

function load(storage: string, fetchVideoDetail: jest.Mock) {
  return withEnv(
    { NEXT_PUBLIC_STORAGE_TYPE: storage, USERNAME: 'boss' },
    () => {
      jest.doMock('@/lib/fetchVideoDetail', () => ({ fetchVideoDetail }));
      return require('@/lib/refreshRecordAndFavorites')
        .default as () => Promise<void>;
    }
  );
}

const rec = (total: number) => ({
  title: '庆余年',
  source_name: 'S',
  cover: 'c',
  index: 3,
  total_episodes: total,
  play_time: 120,
  total_time: 2400,
  save_time: 1700000000000,
});

it('updates changed episode counts for every user and leaves the rest alone', async () => {
  const r = new FakeRedis();
  (global as any).__MOONTV_REDIS_CLIENT__ = r;
  r.strings.set('u:alice:pwd', 'x');
  r.strings.set('u:alice:pr:bfzy+1', JSON.stringify(rec(10)));
  r.strings.set('u:alice:pr:bfzy+2', JSON.stringify(rec(5)));
  r.strings.set('u:alice:pr:broken', JSON.stringify(rec(1)));
  r.strings.set(
    'u:boss:fav:bfzy+1',
    JSON.stringify({
      title: '庆余年',
      source_name: 'S',
      cover: 'c',
      total_episodes: 10,
      save_time: 1,
    })
  );
  const fetchVideoDetail = jest.fn(async ({ id }: { id: string }) => {
    if (id === '1') return { episodes: new Array(12).fill('u') };
    return { episodes: new Array(5).fill('u') };
  });
  const refresh = load('redis', fetchVideoDetail);
  await flush();

  await refresh();

  expect(JSON.parse(r.strings.get('u:alice:pr:bfzy+1') as string)).toEqual(
    rec(12)
  );
  expect(JSON.parse(r.strings.get('u:alice:pr:bfzy+2') as string)).toEqual(
    rec(5)
  );
  expect(
    JSON.parse(r.strings.get('u:boss:fav:bfzy+1') as string).total_episodes
  ).toBe(12);
  // detail for bfzy+1 fetched once even though two users reference it
  expect(
    fetchVideoDetail.mock.calls.filter(([a]) => a.id === '1')
  ).toHaveLength(1);
});

it('keeps the stored count when the detail lookup fails or returns no episodes', async () => {
  const r = new FakeRedis();
  (global as any).__MOONTV_REDIS_CLIENT__ = r;
  r.strings.set('u:boss:pr:bfzy+1', JSON.stringify(rec(10)));
  r.strings.set('u:boss:pr:bfzy+2', JSON.stringify(rec(10)));
  const fetchVideoDetail = jest.fn(async ({ id }: { id: string }) => {
    if (id === '1') throw new Error('source down');
    return { episodes: [] };
  });
  const refresh = load('redis', fetchVideoDetail);
  await flush();

  await refresh();

  expect(JSON.parse(r.strings.get('u:boss:pr:bfzy+1') as string)).toEqual(
    rec(10)
  );
  expect(JSON.parse(r.strings.get('u:boss:pr:bfzy+2') as string)).toEqual(
    rec(10)
  );
});

it('does nothing in localstorage mode (data lives in the browser)', async () => {
  const fetchVideoDetail = jest.fn();
  const refresh = load('localstorage', fetchVideoDetail);
  await refresh();
  expect(fetchVideoDetail).not.toHaveBeenCalled();
});
