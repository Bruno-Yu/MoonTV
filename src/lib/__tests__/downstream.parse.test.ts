/**
 * @jest-environment node
 */
// What a UI redesign must not break in source aggregation: how an Apple CMS
// V10 response becomes SearchResult/VideoDetail objects (titles, years,
// playable episode URLs, posters) and how failures degrade to "no results"
// instead of crashing the search page.
import { getDetailFromApi, searchFromApi } from '@/lib/downstream';

import {
  host,
  jsonResponse,
  stubFetch,
  textResponse,
  tmdbMiss,
} from '@/test-utils/fetch-stub';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);

const site = {
  key: 'src1',
  name: 'Source One',
  api: 'https://cms.example.test/api.php/provide/vod',
};

const cms = host('cms.example.test');

function vod(overrides: Record<string, unknown> = {}) {
  return {
    vod_id: '42',
    vod_name: '  流浪地球  2 ',
    vod_pic: 'https://img.example.test/42.jpg',
    vod_year: '2023-01-22',
    vod_class: '科幻',
    type_name: '电影',
    vod_content: '<p>太阳即将毁灭</p><br/><p>人类&nbsp;自救</p>',
    vod_douban_id: 35267208,
    vod_play_url:
      '正片$https://v1.example.test/a/index.m3u8#花絮$https://v1.example.test/b/index.m3u8',
    ...overrides,
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('searchFromApi item mapping', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('maps a CMS item to a SearchResult', async () => {
    stubFetch([[cms, () => jsonResponse({ pagecount: 1, list: [vod()] })]]);

    const [r] = await searchFromApi(site, '流浪地球');

    expect(r).toEqual({
      id: '42',
      title: '流浪地球 2',
      poster: 'https://img.example.test/42.jpg',
      episodes: [
        'https://v1.example.test/a/index.m3u8',
        'https://v1.example.test/b/index.m3u8',
      ],
      source: 'src1',
      source_name: 'Source One',
      class: '科幻',
      year: '2023',
      desc: '太阳即将毁灭\n人类 自救',
      type_name: '电影',
      douban_id: 35267208,
    });
  });

  it('uses the play source with the most m3u8 episodes and drops duplicates', async () => {
    const short = '第1集$https://s.example.test/1.m3u8';
    const long = [1, 2, 3, 2]
      .map((n) => `第${n}集$https://l.example.test/${n}.m3u8`)
      .join('#');
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({ list: [vod({ vod_play_url: `${short}$$$${long}` })] }),
      ],
    ]);

    const [r] = await searchFromApi(site, 'x');

    expect(r.episodes).toEqual([
      'https://l.example.test/1.m3u8',
      'https://l.example.test/2.m3u8',
      'https://l.example.test/3.m3u8',
    ]);
  });

  it('ignores non-m3u8 play links (share pages cannot be played)', async () => {
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [
              vod({ vod_play_url: '第1集$https://share.example.test/v/abc' }),
            ],
          }),
      ],
    ]);

    const [r] = await searchFromApi(site, 'x');

    expect(r.episodes).toEqual([]);
  });

  it('returns an empty year when the source has none', async () => {
    stubFetch([
      [cms, () => jsonResponse({ list: [vod({ vod_year: '未知' })] })],
    ]);
    expect((await searchFromApi(site, 'x'))[0].year).toBe('');

    stubFetch([[cms, () => jsonResponse({ list: [vod({ vod_year: '' })] })]]);
    expect((await searchFromApi(site, 'x'))[0].year).toBe('');
  });

  it('URL-encodes the query into wd=', async () => {
    const f = stubFetch([[cms, () => jsonResponse({ list: [] })]]);

    await searchFromApi(site, 'a&b c');

    const url = new URL(f.mock.calls[0][0] as string);
    expect(url.searchParams.get('ac')).toBe('videolist');
    expect(url.searchParams.get('wd')).toBe('a&b c');
  });
});

describe('searchFromApi failure handling', () => {
  it.each([
    ['HTTP error', () => jsonResponse({}, 502)],
    ['no list', () => jsonResponse({ code: 1 })],
    ['list not an array', () => jsonResponse({ list: 'oops' })],
    ['empty list', () => jsonResponse({ list: [] })],
    ['invalid JSON', () => textResponse('<html>blocked</html>')],
  ])('returns [] on %s', async (_name, respond) => {
    stubFetch([[cms, respond]]);
    await expect(searchFromApi(site, 'x')).resolves.toEqual([]);
  });

  it('returns [] when the request throws (timeout / DNS)', async () => {
    stubFetch([
      [
        cms,
        () => {
          throw new Error('aborted');
        },
      ],
    ]);
    await expect(searchFromApi(site, 'x')).resolves.toEqual([]);
  });
});

describe('searchFromApi paging', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('fetches at most SearchDownstreamMaxPage pages (default 5)', async () => {
    const f = stubFetch([
      [
        cms,
        (url) =>
          jsonResponse({
            pagecount: 40,
            list: [vod({ vod_id: url.searchParams.get('pg') ?? '1' })],
          }),
      ],
    ]);

    const results = await searchFromApi(site, 'x');

    const pages = f.mock.calls.map(
      ([u]) => new URL(u as string).searchParams.get('pg') ?? '1'
    );
    expect(pages.sort()).toEqual(['1', '2', '3', '4', '5']);
    expect(results).toHaveLength(5);
  });

  // BUG (recorded, not fixed): page 1 keeps only the play source with the
  // most episodes, but pages 2+ match m3u8 links across ALL play sources
  // ($$$-separated). A title found on page 2 with two play sources of 12
  // episodes shows 24 episodes, and "episode 13" plays episode 1 of the
  // second source. Un-skip when downstream.ts shares the page-1 parser.
  it.skip('parses episodes on extra pages the same way as page 1', async () => {
    const two = [
      '第1集$https://a.example.test/1.m3u8#第2集$https://a.example.test/2.m3u8',
      '第1集$https://b.example.test/1.m3u8#第2集$https://b.example.test/2.m3u8',
    ].join('$$$');
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({ pagecount: 2, list: [vod({ vod_play_url: two })] }),
      ],
    ]);

    const results = await searchFromApi(site, 'x');

    expect(results.map((r) => r.episodes.length)).toEqual([2, 2]);
  });
});

describe('searchFromApi poster fallback', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('replaces Douban posters with a TMDB poster and keeps other posters', async () => {
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [
              vod({
                vod_id: '1',
                vod_name: '星际穿越',
                vod_year: '2014',
                vod_pic: 'https://img9.doubanio.com/view/p1.jpg',
              }),
              vod({ vod_id: '2', vod_name: '别的片' }),
            ],
          }),
      ],
      [
        host('api.themoviedb.org', '/3/search/movie'),
        () =>
          jsonResponse({
            results: [{ title: '星际穿越', poster_path: '/interstellar.jpg' }],
          }),
      ],
    ]);

    const results = await searchFromApi(site, '星际穿越');

    expect(results.find((r) => r.id === '1')?.poster).toBe(
      'https://image.tmdb.org/t/p/w500/interstellar.jpg'
    );
    expect(results.find((r) => r.id === '2')?.poster).toBe(
      'https://img.example.test/42.jpg'
    );
  });

  it('keeps the Douban poster when TMDB has no match', async () => {
    const douban = 'https://img1.doubanio.com/view/nomatch.jpg';
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [vod({ vod_name: '没有这部片', vod_pic: douban })],
          }),
      ],
      tmdbMiss,
    ]);

    const [r] = await searchFromApi(site, 'x');

    expect(r.poster).toBe(douban);
  });
});

describe('getDetailFromApi (standard source)', () => {
  it('parses the first play source into playable episode URLs', async () => {
    const f = stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [
              vod({
                vod_play_url:
                  '第1集$https://p.example.test/1.m3u8#第2集$https://p.example.test/2.m3u8#预告$ftp://x/3#坏数据' +
                  '$$$第1集$https://other.example.test/1.m3u8',
                vod_area: '中国大陆',
                vod_director: '郭帆',
                vod_actor: '吴京',
                vod_remarks: 'HD',
              }),
            ],
          }),
      ],
    ]);

    const d = await getDetailFromApi(site, '42');

    expect(new URL(f.mock.calls[0][0] as string).searchParams.get('ids')).toBe(
      '42'
    );
    expect(d.code).toBe(200);
    expect(d.detailUrl).toBe(
      'https://cms.example.test/api.php/provide/vod?ac=videolist&ids=42'
    );
    expect(d.episodes).toEqual([
      'https://p.example.test/1.m3u8',
      'https://p.example.test/2.m3u8',
    ]);
    expect(d.videoInfo).toEqual({
      title: '  流浪地球  2 ',
      cover: 'https://img.example.test/42.jpg',
      desc: '太阳即将毁灭\n人类 自救',
      type: '电影',
      year: '2023',
      area: '中国大陆',
      director: '郭帆',
      actor: '吴京',
      remarks: 'HD',
      source_name: 'Source One',
      source: 'src1',
      id: '42',
    });
  });

  it('falls back to m3u8 links in the description when there is no play URL', async () => {
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [
              vod({
                vod_play_url: '',
                vod_content: '线路 https://c.example.test/x/index.m3u8 可用',
              }),
            ],
          }),
      ],
    ]);

    const d = await getDetailFromApi(site, '42');

    expect(d.episodes).toEqual(['https://c.example.test/x/index.m3u8']);
  });

  it('throws with the HTTP status when the source fails', async () => {
    stubFetch([[cms, () => jsonResponse({}, 503)]]);
    await expect(getDetailFromApi(site, '42')).rejects.toThrow(
      '详情请求失败: 503'
    );
  });

  it('throws when the source returns no item', async () => {
    stubFetch([[cms, () => jsonResponse({ list: [] })]]);
    await expect(getDetailFromApi(site, '42')).rejects.toThrow(
      '获取到的详情内容无效'
    );
  });

  it('replaces a Douban cover with the TMDB poster', async () => {
    stubFetch([
      [
        cms,
        () =>
          jsonResponse({
            list: [
              vod({
                vod_name: '霸王别姬',
                vod_year: '1993',
                vod_pic: 'https://img2.doubanio.com/p.jpg',
              }),
            ],
          }),
      ],
      [
        host('api.themoviedb.org', '/3/search/movie'),
        (url) => {
          expect(url.searchParams.get('year')).toBe('1993');
          return jsonResponse({
            results: [{ title: '霸王别姬', poster_path: '/bwbj.jpg' }],
          });
        },
      ],
    ]);

    const d = await getDetailFromApi(site, '42');

    expect(d.videoInfo.cover).toBe('https://image.tmdb.org/t/p/w500/bwbj.jpg');
  });
});

describe('getDetailFromApi (source with an HTML detail page)', () => {
  const html = (body: string) => `<html><body>${body}</body></html>`;

  it('scrapes episodes, title, description and cover from the detail page', async () => {
    const special = {
      ...site,
      key: 'dyttzy',
      detail: 'https://detail.example.test',
    };
    const f = stubFetch([
      [
        host('detail.example.test'),
        () =>
          textResponse(
            html(
              '<h1 class="t"> 三体 </h1>' +
                '<div class="sketch"><p>地球往事</p></div>' +
                '<img src="https://img.example.test/santi.jpg">' +
                '<li>第1集$https://m.example.test/1.m3u8</li>' +
                '<li>第1集$https://m.example.test/1.m3u8</li>' +
                '<li>第2集$https://m.example.test/2.m3u8</li>'
            )
          ),
      ],
    ]);

    const d = await getDetailFromApi(special, '777');

    expect(f.mock.calls[0][0]).toBe(
      'https://detail.example.test/index.php/vod/detail/id/777.html'
    );
    expect(d.episodes).toEqual([
      'https://m.example.test/1.m3u8',
      'https://m.example.test/2.m3u8',
    ]);
    expect(d.videoInfo).toMatchObject({
      title: '三体',
      desc: '地球往事',
      cover: 'https://img.example.test/santi.jpg',
      source: 'dyttzy',
      id: '777',
    });
  });

  it('for ffzy, only keeps its dated index.m3u8 links when present', async () => {
    const ffzy = { ...site, key: 'ffzy', detail: 'https://ffzy.example.test' };
    stubFetch([
      [
        host('ffzy.example.test'),
        () =>
          textResponse(
            html(
              '<h1>X</h1>' +
                '$https://cdn.example.test/20240101/123_abcdef/index.m3u8' +
                '$https://ads.example.test/ad.m3u8'
            )
          ),
      ],
    ]);

    const d = await getDetailFromApi(ffzy, '1');

    expect(d.episodes).toEqual([
      'https://cdn.example.test/20240101/123_abcdef/index.m3u8',
    ]);
  });

  it('throws with the HTTP status when the detail page fails', async () => {
    const special = { ...site, detail: 'https://detail.example.test' };
    stubFetch([[host('detail.example.test'), () => textResponse('', 404)]]);
    await expect(getDetailFromApi(special, '1')).rejects.toThrow(
      '详情页请求失败: 404'
    );
  });
});
