// The play page resolves (source, id) in the browser: an exact search hit
// first (same source AND id), otherwise /api/detail. Episode URLs from the
// result are what the player loads.
import { setApiToken } from '@/lib/api-token';
import {
  fetchVideoDetail,
  normalizeVideoDetail,
} from '@/lib/fetchVideoDetail.client';

const fetchMock = jest.fn();
const ok = (body: unknown) => ({ ok: true, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
  setApiToken('');
});

const item = (source: string, id: string) => ({
  id,
  source,
  title: '庆余年',
  episodes: [`https://e/${source}/${id}.m3u8`],
});

it('returns the search result with the same source and id', async () => {
  fetchMock.mockResolvedValueOnce(
    ok({ results: [item('a', '9'), item('b', '1'), item('a', '1')] })
  );

  const r = await fetchVideoDetail({
    source: 'a',
    id: '1',
    fallbackTitle: ' 庆余年 ',
  });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(
    `/api/search?q=${encodeURIComponent('庆余年')}`
  );
  expect(r.episodes).toEqual(['https://e/a/1.m3u8']);
});

it('falls back to /api/detail and maps its fields', async () => {
  fetchMock
    .mockResolvedValueOnce(ok({ results: [item('b', '1')] }))
    .mockResolvedValueOnce(
      ok({
        episodes: ['https://d/1.m3u8'],
        videoInfo: {
          id: '1',
          title: ' 庆余年 ',
          cover: 'c.jpg',
          source: 'a',
          source_name: 'A',
          remarks: '完结',
          year: '2019',
          desc: 'd',
          type: '剧集',
        },
      })
    );

  const r = await fetchVideoDetail({
    source: 'a',
    id: '1',
    fallbackTitle: '庆余年',
  });

  expect(fetchMock.mock.calls[1][0]).toBe('/api/detail?source=a&id=1');
  expect(r).toEqual({
    id: '1',
    title: '庆余年',
    poster: 'c.jpg',
    episodes: ['https://d/1.m3u8'],
    source: 'a',
    source_name: 'A',
    class: '完结',
    year: '2019',
    desc: 'd',
    type_name: '剧集',
  });
});

it('uses the fallback year when the detail has none, and survives a failed search', async () => {
  fetchMock
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(
      ok({ episodes: [], videoInfo: { title: 'T', source_name: 'A' } })
    );

  const r = await fetchVideoDetail({
    source: 'a',
    id: '7',
    fallbackTitle: 'T',
    fallbackYear: '2001',
  });

  expect(r).toMatchObject({ id: '7', source: 'a', year: '2001', episodes: [] });
});

it('throws when /api/detail fails', async () => {
  fetchMock.mockResolvedValueOnce({ ok: false });
  await expect(fetchVideoDetail({ source: 'a', id: '1' })).rejects.toThrow(
    '获取详情失败'
  );
});

it('normalizes missing title and episodes without throwing a TypeError', () => {
  expect(
    normalizeVideoDetail(
      { videoInfo: { source_name: 'A' } },
      {
        source: 'a',
        id: '75860',
        fallbackTitle: ' 备用片名 ',
        fallbackYear: '2024',
      }
    )
  ).toEqual({
    id: '75860',
    title: '备用片名',
    poster: '',
    episodes: [],
    source: 'a',
    source_name: 'A',
    class: '',
    year: '2024',
    desc: '',
    type_name: '',
  });
});

it('falls back to detail when the search response has no results array', async () => {
  fetchMock
    .mockResolvedValueOnce(ok({}))
    .mockResolvedValueOnce(ok({ videoInfo: {}, episodes: undefined }));

  await expect(
    fetchVideoDetail({
      source: 'dyttzy',
      id: '75860',
      fallbackTitle: '测试',
    })
  ).resolves.toMatchObject({ episodes: [], title: '测试' });
});
