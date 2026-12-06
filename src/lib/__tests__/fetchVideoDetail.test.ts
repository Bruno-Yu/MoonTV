/**
 * @jest-environment node
 */
// The play page and the hourly refresh job resolve a (source, id) pair to a
// playable detail. A search hit for the exact source+id wins (it is cached
// and cheaper); otherwise the detail endpoint is used.
import { getDetailFromApi, searchFromApi } from '@/lib/downstream';
import { fetchVideoDetail } from '@/lib/fetchVideoDetail';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);
jest.mock('@/lib/downstream', () => ({
  searchFromApi: jest.fn(),
  getDetailFromApi: jest.fn(),
}));

const search = searchFromApi as jest.MockedFunction<typeof searchFromApi>;
const detail = getDetailFromApi as jest.MockedFunction<typeof getDetailFromApi>;

// any real key from config.json
const SOURCE = 'bfzy';

const hit = {
  id: '9',
  title: '庆余年',
  poster: 'p.jpg',
  episodes: ['https://e/1.m3u8'],
  source: SOURCE,
  source_name: '暴风资源',
  class: '剧情',
  year: '2019',
  desc: 'd',
  type_name: '国产剧',
  douban_id: 1,
};

const detailResult = {
  code: 200,
  episodes: ['https://d/1.m3u8', 'https://d/2.m3u8'],
  detailUrl: 'u',
  videoInfo: {
    title: '庆余年',
    cover: 'c.jpg',
    desc: 'dd',
    type: '国产剧',
    year: '2019',
    remarks: '更新至2集',
    source_name: '暴风资源',
    source: SOURCE,
    id: '9',
  },
};

beforeEach(() => {
  search.mockReset();
  detail.mockReset();
});

it('returns the search hit with the same source and id without calling detail', async () => {
  search.mockResolvedValue([{ ...hit, id: '8' }, hit]);

  const r = await fetchVideoDetail({
    source: SOURCE,
    id: '9',
    fallbackTitle: ' 庆余年 ',
  });

  expect(search.mock.calls[0][1]).toBe('庆余年');
  expect(detail).not.toHaveBeenCalled();
  expect(r).toEqual(hit);
});

it('falls back to the detail endpoint when search has no exact match', async () => {
  search.mockResolvedValue([{ ...hit, id: '8' }]);
  detail.mockResolvedValue(detailResult);

  const r = await fetchVideoDetail({
    source: SOURCE,
    id: '9',
    fallbackTitle: '庆余年',
  });

  expect(detail).toHaveBeenCalledWith(
    expect.objectContaining({ key: SOURCE }),
    '9'
  );
  expect(r).toEqual({
    id: '9',
    title: '庆余年',
    poster: 'c.jpg',
    episodes: detailResult.episodes,
    source: SOURCE,
    source_name: '暴风资源',
    class: '更新至2集',
    year: '2019',
    desc: 'dd',
    type_name: '国产剧',
  });
});

it('skips search when no title is given, and survives a search failure', async () => {
  detail.mockResolvedValue(detailResult);
  await fetchVideoDetail({ source: SOURCE, id: '9' });
  expect(search).not.toHaveBeenCalled();

  search.mockRejectedValue(new Error('down'));
  await expect(
    fetchVideoDetail({ source: SOURCE, id: '9', fallbackTitle: 'x' })
  ).resolves.toMatchObject({ id: '9' });
});

it('rejects an unknown source', async () => {
  await expect(
    fetchVideoDetail({ source: 'no-such-source', id: '1' })
  ).rejects.toThrow('无效的API来源');
});
