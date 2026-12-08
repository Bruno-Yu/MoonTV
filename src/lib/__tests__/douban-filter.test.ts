import {
  buildDoubanFilterUrl,
  formatRatingCount,
  mapDoubanFilterItems,
  parseLibraryFilter,
} from '@/lib/douban-filter';

const p = (q: string) => parseLibraryFilter(new URLSearchParams(q));

// The library proxies user-chosen filters to Douban. Only whitelisted values
// may pass, so the route can never be used to send arbitrary strings upstream.
describe('parseLibraryFilter', () => {
  it('defaults to popular movies with no filters', () => {
    expect(p('')).toEqual({
      kind: 'movie',
      genre: '',
      region: '',
      year: '',
      score: '',
      sort: 'U',
      start: 0,
    });
  });

  it('accepts whitelisted Simplified values', () => {
    expect(
      p('kind=tv&genre=悬疑&region=韩国&year=2020年代&score=8&sort=T&start=24')
    ).toMatchObject({
      kind: 'tv',
      genre: '悬疑',
      region: '韩国',
      year: '2020年代',
      score: '8',
      sort: 'T',
      start: 24,
    });
  });

  it.each([
    'kind=anime',
    'genre=<script>',
    'genre=懸疑', // Traditional label, not the value Douban expects
    'region=火星',
    'year=1999',
    'score=6',
    'sort=X',
    'start=-1',
    'start=1.5',
    'start=99999',
  ])('rejects %s', (q) => {
    expect(p(q)).toBeNull();
  });
});

describe('buildDoubanFilterUrl', () => {
  it('maps the filter onto the Douban recommend API', () => {
    const f = p(
      'kind=tv&genre=悬疑&region=韩国&year=2023&score=8&sort=S&start=48'
    )!;
    const url = new URL(buildDoubanFilterUrl(f));
    expect(url.origin + url.pathname).toBe(
      'https://m.douban.com/rexxar/api/v2/tv/recommend'
    );
    expect(JSON.parse(url.searchParams.get('selected_categories')!)).toEqual({
      类型: '悬疑',
      地区: '韩国',
    });
    expect(url.searchParams.get('tags')).toBe('悬疑,韩国,2023');
    expect(url.searchParams.get('score_range')).toBe('8,10');
    expect(url.searchParams.get('sort')).toBe('S');
    expect(url.searchParams.get('start')).toBe('48');
  });

  it('sends empty categories and the full score range when unfiltered', () => {
    const url = new URL(buildDoubanFilterUrl(p('')!));
    expect(url.searchParams.get('selected_categories')).toBe('{}');
    expect(url.searchParams.get('score_range')).toBe('0,10');
    expect(url.searchParams.get('tags')).toBe('');
  });
});

describe('mapDoubanFilterItems', () => {
  it('keeps titles, rating and rating count, and drops non-video entries', () => {
    const { items, total } = mapDoubanFilterItems({
      total: 500,
      items: [
        {
          id: '35267208',
          title: '流浪地球2',
          type: 'movie',
          year: '2023',
          pic: { normal: 'https://img.doubanio.com/a.jpg' },
          rating: { value: 8.3, count: 1434489 },
        },
        { id: 'x', title: '片單廣告', type: 'doulist' },
        { id: '2', title: '沒評分的新片', type: 'tv', rating: null },
      ],
    });
    expect(total).toBe(500);
    expect(items).toEqual([
      {
        id: '35267208',
        title: '流浪地球2',
        poster: 'https://img.doubanio.com/a.jpg',
        rate: '8.3',
        ratingCount: 1434489,
        year: '2023',
      },
      {
        id: '2',
        title: '沒評分的新片',
        poster: '',
        rate: '',
        ratingCount: 0,
        year: '',
      },
    ]);
  });

  it('survives an empty or malformed response', () => {
    expect(mapDoubanFilterItems(null)).toEqual({ items: [], total: 0 });
  });
});

describe('formatRatingCount', () => {
  it.each([
    [1434489, '143 萬人評分'],
    [13000, '1.3 萬人評分'],
    [856, '856 人評分'],
    [0, ''],
  ])('%d → %s', (n, s) => {
    expect(formatRatingCount(n)).toBe(s);
  });
});
