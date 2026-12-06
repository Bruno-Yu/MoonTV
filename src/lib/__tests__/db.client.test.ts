/* eslint-disable @typescript-eslint/no-explicit-any */
// Browser storage used by every page. In localstorage mode data lives under
// fixed localStorage keys (users' existing data depends on them); in database
// mode the same functions call the user-data APIs. A redesign must keep both.
export {};

type Client = typeof import('@/lib/db.client');

function load(storageType: string): Client {
  process.env.NEXT_PUBLIC_STORAGE_TYPE = storageType;
  let m!: Client;
  jest.isolateModules(() => {
    m = require('@/lib/db.client');
  });
  return m;
}

const rec = {
  title: '庆余年',
  source_name: 'S',
  year: '2019',
  cover: 'c',
  index: 2,
  total_episodes: 46,
  play_time: 60,
  total_time: 2400,
  save_time: 1,
};
const fav = {
  title: '庆余年',
  source_name: 'S',
  year: '2019',
  cover: 'c',
  total_episodes: 46,
  save_time: 1,
};

const saved = process.env.NEXT_PUBLIC_STORAGE_TYPE;
afterAll(() => {
  process.env.NEXT_PUBLIC_STORAGE_TYPE = saved;
});
beforeEach(() => {
  localStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('localstorage mode', () => {
  let c: Client;
  beforeEach(() => {
    c = load('localstorage');
  });

  it('keeps play records under moontv_play_records keyed <source>+<id>', async () => {
    await c.savePlayRecord('bfzy', '1', rec);
    expect(
      JSON.parse(localStorage.getItem('moontv_play_records') as string)
    ).toEqual({
      'bfzy+1': rec,
    });
    expect(await c.getAllPlayRecords()).toEqual({ 'bfzy+1': rec });

    await c.deletePlayRecord('bfzy', '1');
    expect(await c.getAllPlayRecords()).toEqual({});

    await c.savePlayRecord('bfzy', '2', rec);
    await c.clearAllPlayRecords();
    expect(localStorage.getItem('moontv_play_records')).toBeNull();
  });

  it('keeps favorites under moontv_favorites and toggles them', async () => {
    await expect(c.toggleFavorite('a', '1')).rejects.toThrow('收藏数据缺失');
    expect(await c.toggleFavorite('a', '1', fav)).toBe(true);
    expect(
      JSON.parse(localStorage.getItem('moontv_favorites') as string)
    ).toEqual({
      'a+1': fav,
    });
    expect(await c.isFavorited('a', '1')).toBe(true);
    expect(await c.toggleFavorite('a', '1')).toBe(false);
    expect(await c.getAllFavorites()).toEqual({});

    await c.saveFavorite('a', '2', fav);
    await c.clearAllFavorites();
    expect(localStorage.getItem('moontv_favorites')).toBeNull();
  });

  it('keeps search history newest-first, trimmed, unique, max 20', async () => {
    for (let i = 1; i <= 21; i++) await c.addSearchHistory(`k${i}`);
    await c.addSearchHistory('  k5  ');
    await c.addSearchHistory('   ');

    const h = await c.getSearchHistory();
    expect(h).toHaveLength(20);
    expect(h.slice(0, 2)).toEqual(['k5', 'k21']);
    expect(h.filter((k) => k === 'k5')).toHaveLength(1);
    expect(
      JSON.parse(localStorage.getItem('moontv_search_history') as string)
    ).toEqual(h);

    await c.deleteSearchHistory(' k21 ');
    expect(await c.getSearchHistory()).not.toContain('k21');
    await c.clearSearchHistory();
    expect(await c.getSearchHistory()).toEqual([]);
  });

  it('treats corrupt stored JSON as empty instead of crashing the page', async () => {
    localStorage.setItem('moontv_play_records', '{oops');
    localStorage.setItem('moontv_favorites', '{oops');
    localStorage.setItem('moontv_search_history', '"not an array"');
    expect(await c.getAllPlayRecords()).toEqual({});
    expect(await c.getAllFavorites()).toEqual({});
    expect(await c.getSearchHistory()).toEqual([]);
  });
});

describe('database mode', () => {
  let c: Client;
  let fetchMock: jest.Mock;
  const ok = (body: unknown = {}) => ({
    ok: true,
    status: 200,
    json: async () => body,
  });

  const last = () => fetchMock.mock.calls[fetchMock.mock.calls.length - 1];

  beforeEach(() => {
    c = load('redis');
    fetchMock = jest.fn(async () => ok());
    global.fetch = fetchMock as any;
  });

  it('calls the user-data APIs with the <source>+<id> key', async () => {
    await c.savePlayRecord('bfzy', '1', rec);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/playrecords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'bfzy+1', record: rec }),
    });

    await c.deletePlayRecord('bfzy', '1');
    expect(last()).toEqual([
      '/api/playrecords?key=bfzy%2B1',
      { method: 'DELETE' },
    ]);

    await c.saveFavorite('a', '1', fav);
    expect(JSON.parse(last()[1].body)).toEqual({
      key: 'a+1',
      favorite: fav,
    });

    await c.deleteFavorite('a', '1');
    expect(last()[0]).toBe('/api/favorites?key=a%2B1');

    await c.addSearchHistory(' 海贼王 ');
    expect(JSON.parse(last()[1].body)).toEqual({
      keyword: '海贼王',
    });

    await c.deleteSearchHistory('海贼王');
    expect(last()[0]).toBe(
      `/api/searchhistory?keyword=${encodeURIComponent('海贼王')}`
    );

    await c.clearSearchHistory();
    await c.clearAllPlayRecords();
    await c.clearAllFavorites();
    expect(
      fetchMock.mock.calls.slice(-3).map(([u, i]) => [u, i.method])
    ).toEqual([
      ['/api/searchhistory', 'DELETE'],
      ['/api/playrecords', 'DELETE'],
      ['/api/favorites', 'DELETE'],
    ]);
    expect(localStorage.length).toBe(0);
  });

  it('reads lists from the APIs', async () => {
    fetchMock.mockResolvedValueOnce(ok({ 'a+1': rec }));
    expect(await c.getAllPlayRecords()).toEqual({ 'a+1': rec });
    fetchMock.mockResolvedValueOnce(ok({ 'a+1': fav }));
    expect(await c.getAllFavorites()).toEqual({ 'a+1': fav });
    fetchMock.mockResolvedValueOnce(ok(['x']));
    expect(await c.getSearchHistory()).toEqual(['x']);
  });

  it('isFavorited is true only for a non-null favorite', async () => {
    fetchMock.mockResolvedValueOnce(ok(fav));
    expect(await c.isFavorited('a', '1')).toBe(true);
    fetchMock.mockResolvedValueOnce(ok(null));
    expect(await c.isFavorited('a', '1')).toBe(false);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    expect(await c.isFavorited('a', '1')).toBe(false);
  });

  it('surfaces failed saves so the UI can react', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(c.savePlayRecord('a', '1', rec)).rejects.toThrow('500');
    await expect(c.saveFavorite('a', '1', fav)).rejects.toThrow('500');
    await expect(c.deleteFavorite('a', '1')).rejects.toThrow('500');
    await expect(c.deletePlayRecord('a', '1')).rejects.toThrow('500');
    await expect(c.getAllPlayRecords()).rejects.toThrow('500');
  });
});
