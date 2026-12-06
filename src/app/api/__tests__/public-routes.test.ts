/**
 * @jest-environment node
 */
// Public APIs the search, detail and home pages call. Upstream video sources,
// TMDB and Douban are served from fixtures; nothing reaches the network.
import { App, loadApp } from '@/test-utils/app';
import { request } from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';
import {
  FetchRoute,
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

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

let app: App;
beforeEach(async () => {
  app = await loadApp('localstorage', { PASSWORD: undefined });
});

const get = (path: string, url: string) =>
  app.route(path).GET(request(url)) as Promise<Response>;

const sites = () => app.config.getAvailableApiSites();

const vod = (id: string, name: string) => ({
  vod_id: id,
  vod_name: name,
  vod_pic: `https://img.example.test/${id}.jpg`,
  vod_year: '2013',
  vod_play_url: `第1集$https://v.example.test/${id}/1.m3u8`,
});

/** Fixture upstream: source index → list it returns ('fail' = HTTP 500). */
function upstreams(bySource: Record<number, unknown[] | 'fail' | 'throw'>) {
  const all = sites();
  const routes: FetchRoute[] = all.map((s, i) => [
    (u) => u.href.startsWith(s.api),
    () => {
      const v = bySource[i] ?? [];
      if (v === 'throw') throw new Error('timeout');
      if (v === 'fail') return jsonResponse({}, 500);
      return jsonResponse({ pagecount: 1, list: v });
    },
  ]);
  return stubFetch([...routes, tmdbMiss]);
}

describe('GET /api/search', () => {
  it('aggregates every enabled source, tagging results with their source', async () => {
    const [a, b] = sites();
    upstreams({
      0: [vod('1', '进击的巨人')],
      1: [vod('2', '进击的巨人 第二季')],
      2: 'fail',
      3: 'throw',
    });

    const res = await get('search', '/api/search?q=进击的巨人');
    const { results } = await res.json();

    expect(res.status).toBe(200);
    expect(results.map((r: any) => [r.source, r.source_name, r.id])).toEqual([
      [a.key, a.name, '1'],
      [b.key, b.name, '2'],
    ]);
    expect(results[0].episodes).toEqual(['https://v.example.test/1/1.m3u8']);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=7200');
  });

  it('asks every enabled source exactly once, and skips disabled ones', async () => {
    const all = app.config.getConfig().SourceConfig;
    all[1].disabled = true;
    const f = upstreams({});

    await get('search', '/api/search?q=x');

    const asked = f.mock.calls.map(([u]) => new URL(u as string).origin);
    expect(asked.sort()).toEqual(
      all
        .filter((s) => !s.disabled)
        .map((s) => new URL(s.api).origin)
        .sort()
    );
  });

  it('converts a Traditional query before asking sources', async () => {
    const f = upstreams({});
    await get('search', `/api/search?q=${encodeURIComponent('進擊的巨人')}`);
    const wds = new Set(
      f.mock.calls.map(([u]) => new URL(u as string).searchParams.get('wd'))
    );
    expect([...wds]).toEqual(['进击的巨人']);
  });

  it('returns an empty list without calling sources when q is missing', async () => {
    const f = upstreams({});
    const res = await get('search', '/api/search');
    expect(await res.json()).toEqual({ results: [] });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('GET /api/search/one (OrionTV)', () => {
  it('returns only exact title matches from the requested source', async () => {
    const target = sites()[1];
    upstreams({ 1: [vod('1', '海贼王'), vod('2', '海贼王 剧场版')] });

    const res = await get(
      'search/one',
      `/api/search/one?q=${encodeURIComponent('海賊王')}&resourceId=${
        target.key
      }`
    );

    expect(res.status).toBe(200);
    const { results } = await res.json();
    expect(results.map((r: any) => [r.id, r.source])).toEqual([
      ['1', target.key],
    ]);
  });

  it('404s for an unknown source or no exact match; reports missing params', async () => {
    upstreams({ 0: [vod('1', '海贼王 剧场版')] });
    expect(
      (await get('search/one', '/api/search/one?q=x&resourceId=nope')).status
    ).toBe(404);
    expect(
      (
        await get(
          'search/one',
          `/api/search/one?q=海贼王&resourceId=${sites()[0].key}`
        )
      ).status
    ).toBe(404);
    const missing = await get('search/one', '/api/search/one?q=x');
    expect((await missing.json()).error).toMatch('缺少必要参数');
  });
});

describe('GET /api/search/resources (OrionTV)', () => {
  it('lists the enabled sources', async () => {
    app.config.getConfig().SourceConfig[0].disabled = true;
    const res = await get('search/resources', '/api/search/resources');
    expect(await res.json()).toEqual(sites());
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=7200');
  });
});

describe('GET /api/detail', () => {
  it('returns the parsed detail for a known source', async () => {
    const s = sites().find((x) => !x.detail)!;
    stubFetch([
      [
        (u) => u.href.startsWith(s.api),
        (u) => {
          expect(u.searchParams.get('ids')).toBe('abc-1');
          return jsonResponse({ list: [vod('abc-1', '三体')] });
        },
      ],
    ]);

    const res = await get('detail', `/api/detail?source=${s.key}&id=abc-1`);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.episodes).toEqual(['https://v.example.test/abc-1/1.m3u8']);
    expect(body.videoInfo).toMatchObject({ title: '三体', source: s.key });
  });

  it.each([
    ['/api/detail?id=1', 400, '缺少必要参数'],
    ['/api/detail?source=x', 400, '缺少必要参数'],
    ['/api/detail?source=x&id=1%3Bdrop', 400, '无效的视频ID格式'],
    ['/api/detail?source=x&id=..%2F..%2Fetc', 400, '无效的视频ID格式'],
    ['/api/detail?source=nope&id=1', 400, '无效的API来源'],
  ])('%s → %i %s', async (url, status, error) => {
    stubFetch([]);
    const res = await get('detail', url);
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBe(error);
  });

  it('returns 500 with the reason when the source fails', async () => {
    const s = sites().find((x) => !x.detail)!;
    stubFetch([[(u) => u.href.startsWith(s.api), () => jsonResponse({}, 502)]]);
    const res = await get('detail', `/api/detail?source=${s.key}&id=1`);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('详情请求失败: 502');
  });
});

describe('GET /api/image-proxy', () => {
  it('streams an allowed image with its content type and a 1-day cache', async () => {
    const f = stubFetch([
      [
        host('img3.doubanio.com'),
        () =>
          new Response('PNGDATA', {
            headers: { 'content-type': 'image/png' },
          }),
      ],
    ]);

    const res = await get(
      'image-proxy',
      `/api/image-proxy?url=${encodeURIComponent(
        'https://img3.doubanio.com/p.png'
      )}`
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('PNGDATA');
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect((f.mock.calls[0][1] as RequestInit).headers).toMatchObject({
      Referer: 'https://movie.douban.com/',
    });
  });

  it.each([
    ['', 400],
    ['not a url', 400],
    ['http://127.0.0.1/x.png', 403],
    ['http://192.168.1.10/x.png', 403],
    ['http://localhost/x.png', 403],
    ['https://evil.example.com/x.png', 403],
    ['https://doubanio.com.evil.test/x.png', 403],
  ])('rejects %p with %i', async (target, status) => {
    const f = stubFetch([]);
    const res = await get(
      'image-proxy',
      `/api/image-proxy?url=${encodeURIComponent(target)}`
    );
    expect(res.status).toBe(status);
    expect(f).not.toHaveBeenCalled();
  });

  it('passes through upstream errors and turns failures into 500', async () => {
    stubFetch([[host('image.tmdb.org'), () => textResponse('', 404)]]);
    const url = `/api/image-proxy?url=${encodeURIComponent(
      'https://image.tmdb.org/t/p/w500/x.jpg'
    )}`;
    expect((await get('image-proxy', url)).status).toBe(404);

    stubFetch([]);
    expect((await get('image-proxy', url)).status).toBe(500);
  });
});

describe('GET /api/douban', () => {
  const douban = host('movie.douban.com', '/j/search_subjects');

  it('maps Douban subjects and swaps Douban posters for TMDB ones', async () => {
    const f = stubFetch([
      [
        douban,
        () =>
          jsonResponse({
            subjects: [
              {
                id: '1',
                title: '霸王别姬',
                cover: 'https://img1.doubanio.com/a.jpg',
                rate: '9.6',
              },
              {
                id: '2',
                title: '无匹配',
                cover: 'https://img1.doubanio.com/b.jpg',
                rate: '8.0',
              },
            ],
          }),
      ],
      [
        host('api.themoviedb.org', '/3/search/movie'),
        (u) =>
          jsonResponse({
            results:
              u.searchParams.get('query') === '霸王别姬'
                ? [{ title: '霸王别姬', poster_path: '/b.jpg' }]
                : [],
          }),
      ],
      tmdbMiss,
    ]);

    const res = await get(
      'douban',
      '/api/douban?type=movie&tag=热门&pageSize=2&pageStart=20'
    );
    const body = await res.json();

    const sent = new URL(f.mock.calls[0][0] as string);
    expect(sent.searchParams.get('type')).toBe('movie');
    expect(sent.searchParams.get('page_limit')).toBe('2');
    expect(sent.searchParams.get('page_start')).toBe('20');
    expect(body).toEqual({
      code: 200,
      message: '获取成功',
      list: [
        {
          id: '1',
          title: '霸王别姬',
          poster: 'https://image.tmdb.org/t/p/w500/b.jpg',
          rate: '9.6',
        },
        {
          id: '2',
          title: '无匹配',
          poster: 'https://img1.doubanio.com/b.jpg',
          rate: '8.0',
        },
      ],
    });
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=7200');
  });

  it('parses the Top 250 HTML page', async () => {
    const entry = (id: string, title: string, rate: string) =>
      `<div class="item"><a href="https://movie.douban.com/subject/${id}/">` +
      `<img width="100" alt="${title}" src="http://img2.doubanio.com/${id}.jpg"></a>` +
      `<span class="rating_num" property="v:average">${rate}</span></div>`;
    const f = stubFetch([
      [
        host('movie.douban.com', '/top250'),
        () =>
          textResponse(
            entry('1292052', '肖申克的救赎', '9.7') +
              entry('1291546', '霸王别姬', '9.6')
          ),
      ],
      tmdbMiss,
    ]);

    const res = await get(
      'douban',
      '/api/douban?type=movie&tag=top250&pageStart=25'
    );
    const body = await res.json();

    expect(
      new URL(f.mock.calls[0][0] as string).searchParams.get('start')
    ).toBe('25');
    expect(body.list).toEqual([
      {
        id: '1292052',
        title: '肖申克的救赎',
        poster: 'https://img2.doubanio.com/1292052.jpg',
        rate: '9.7',
      },
      {
        id: '1291546',
        title: '霸王别姬',
        poster: 'https://img2.doubanio.com/1291546.jpg',
        rate: '9.6',
      },
    ]);
  });

  it.each([
    ['/api/douban?type=tv', 'type 或 tag'],
    ['/api/douban?type=book&tag=x', 'tv 或 movie'],
    ['/api/douban?type=tv&tag=x&pageSize=0', '1-100'],
    ['/api/douban?type=tv&tag=x&pageSize=101', '1-100'],
    ['/api/douban?type=tv&tag=x&pageStart=-1', '不能小于 0'],
  ])('%s → 400', async (url, msg) => {
    stubFetch([]);
    const res = await get('douban', url);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(msg);
  });

  it('returns 500 when Douban fails', async () => {
    stubFetch([
      [douban, () => jsonResponse({}, 418)],
      [host('movie.douban.com', '/top250'), () => textResponse('', 503)],
    ]);
    expect((await get('douban', '/api/douban?type=tv&tag=x')).status).toBe(500);
    expect(
      (await get('douban', '/api/douban?type=movie&tag=top250')).status
    ).toBe(500);
  });
});

describe('GET /api/server-config', () => {
  it('reports site name and storage type, with an API token only when API_SECRET is set', async () => {
    let body = await (await get('server-config', '/api/server-config')).json();
    expect(body).toEqual({ SiteName: 'MoonTV', StorageType: 'localstorage' });

    process.env.API_SECRET = 'api-secret';
    body = await (await get('server-config', '/api/server-config')).json();
    expect(body.apiToken).toMatch(/^[0-9a-f]{64}$/);
  });
});
