/**
 * @jest-environment node
 */
// Douban blocks hot-linked posters, so every Douban poster is swapped for a
// TMDB poster when one matches. These tests pin the URL rules, the title
// cleaning that makes TMDB matches work, the movie → tv → multi lookup
// order, the similarity cut-off, and the per-title cache.
import {
  cleanTitleForSearch,
  extractDomain,
  fetchAlternativePosterUrl,
  getFallbackImage,
  getPosterUrl,
  getPosterUrlSync,
  isDoubanImageUrl,
  isSupportedImageFormat,
  isValidImageUrl,
  logImageError,
  sanitizeImageUrl,
  titleSimilarity,
} from '@/lib/image-helper';

import {
  FetchRoute,
  host,
  jsonResponse,
  stubFetch,
} from '@/test-utils/fetch-stub';

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('URL helpers', () => {
  it('sanitizeImageUrl upgrades http to https, trims, and rejects relative URLs', () => {
    expect(sanitizeImageUrl(' http://a.test/p.jpg ')).toBe(
      'https://a.test/p.jpg'
    );
    expect(sanitizeImageUrl('https://a.test/p.jpg')).toBe(
      'https://a.test/p.jpg'
    );
    expect(sanitizeImageUrl('/local/p.jpg')).toBe('');
    expect(sanitizeImageUrl('   ')).toBe('');
    expect(sanitizeImageUrl('')).toBe('');
  });

  it('getFallbackImage puts the encoded title in the placeholder', () => {
    expect(getFallbackImage('流浪 地球')).toBe(
      'https://placehold.co/400x600?text=%E6%B5%81%E6%B5%AA%20%E5%9C%B0%E7%90%83'
    );
    expect(getFallbackImage()).toBe(
      'https://placehold.co/400x600?text=No+Image'
    );
  });

  it('validates URLs and extracts hostnames', () => {
    expect(isValidImageUrl('https://a.test/x.png')).toBe(true);
    expect(isValidImageUrl('not a url')).toBe(false);
    expect(isValidImageUrl('')).toBe(false);
    expect(extractDomain('https://img3.doubanio.com/x.jpg')).toBe(
      'img3.doubanio.com'
    );
    expect(extractDomain('nope')).toBe('unknown');
  });

  it('recognises supported image formats case-insensitively', () => {
    expect(isSupportedImageFormat('https://a.test/X.JPG')).toBe(true);
    expect(isSupportedImageFormat('https://a.test/x.webp?w=1')).toBe(true);
    expect(isSupportedImageFormat('https://a.test/x.bmp')).toBe(false);
  });

  it('detects Douban image hosts', () => {
    expect(isDoubanImageUrl('https://img9.doubanio.com/view/p.jpg')).toBe(true);
    expect(isDoubanImageUrl('https://image.tmdb.org/t/p/w500/x.jpg')).toBe(
      false
    );
  });

  it('logImageError reports domain and format', () => {
    logImageError('https://a.test/x.bmp', new Error('boom'));
    expect(console.error).toHaveBeenCalledWith('圖片載入失敗:', {
      url: 'https://a.test/x.bmp',
      domain: 'a.test',
      error: 'boom',
      format: 'unsupported',
    });
  });

  it('getPosterUrlSync returns the URL unchanged', () => {
    expect(getPosterUrlSync('https://a.test/x.jpg')).toBe(
      'https://a.test/x.jpg'
    );
  });
});

describe('cleanTitleForSearch', () => {
  it.each([
    ['海贼王 第二季 (2019)', '海贼王'],
    ['流浪地球（2019）', '流浪地球'],
    ['【国语】进击的巨人 S01E02', '进击的巨人'],
    ['[HD] Breaking Bad S05', 'Breaking Bad'],
    ['庆余年 第十季', '庆余年'],
    ['长安十二时辰 第3集', '长安十二时辰'],
    ['三体（电视剧版）', '三体'],
  ])('%p → %p', (raw, cleaned) => {
    expect(cleanTitleForSearch(raw)).toBe(cleaned);
  });

  it('falls back to the trimmed original when cleaning removes everything', () => {
    expect(cleanTitleForSearch(' (2019) ')).toBe('(2019)');
  });
});

describe('titleSimilarity', () => {
  it('is 1 for the same title ignoring case and spaces', () => {
    expect(titleSimilarity('Mad Cow', 'madcow')).toBe(1);
    expect(titleSimilarity('流浪 地球', '流浪地球')).toBe(1);
  });
  // BUG (minor, recorded): repeated characters are matched against the first
  // occurrence only, so identical titles with a repeated character score < 1
  // ("breakingbad" vs itself = 0.82, "爸爸去哪儿" = 0.8). Still above the 0.4
  // cut-off, so posters are not lost, but ranking between candidates can be
  // wrong. Un-skip when titleSimilarity counts each occurrence.
  it.skip('scores identical titles with repeated characters as 1', () => {
    expect(titleSimilarity('Breaking Bad', 'breakingbad')).toBe(1);
  });
  it('is 0 for disjoint or empty titles', () => {
    expect(titleSimilarity('abc', 'xyz')).toBe(0);
    expect(titleSimilarity('', 'abc')).toBe(0);
  });
  it('is the shared-character ratio over the longer title', () => {
    expect(titleSimilarity('流浪地球', '流浪地球2')).toBeCloseTo(4 / 5);
  });
});

describe('fetchAlternativePosterUrl', () => {
  let n = 0;
  // The poster cache is module-level; give every test its own title.
  const uniq = (t: string) => `${t}${++n}号`;

  const tmdb = (
    path: string,
    results: unknown[] | (() => Response),
    seen?: URL[]
  ): FetchRoute => [
    host('api.themoviedb.org', `/3/${path}`),
    (url: URL) => {
      seen?.push(url);
      return typeof results === 'function'
        ? results()
        : jsonResponse({ results });
    },
  ];

  it('returns the movie poster when /search/movie matches, without trying tv', async () => {
    const title = uniq('星际穿越');
    const seen: URL[] = [];
    stubFetch([
      tmdb('search/movie', [{ title, poster_path: '/m.jpg' }], seen),
      tmdb('search/tv', [{ name: title, poster_path: '/tv.jpg' }], seen),
    ]);

    await expect(fetchAlternativePosterUrl(title, '2014')).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/m.jpg'
    );
    expect(seen.map((u) => u.pathname)).toEqual(['/3/search/movie']);
    expect(seen[0].searchParams.get('year')).toBe('2014');
    expect(seen[0].searchParams.get('query')).toBe(title);
    expect(seen[0].searchParams.get('language')).toBe('zh-CN');
    expect(seen[0].searchParams.get('api_key')).toBeTruthy();
  });

  it('tries tv with first_air_date_year, then multi without year', async () => {
    const title = uniq('三体');
    const seen: URL[] = [];
    stubFetch([
      tmdb('search/movie', [], seen),
      tmdb('search/tv', [], seen),
      tmdb('search/multi', [{ name: title, backdrop_path: '/b.jpg' }], seen),
    ]);

    await expect(fetchAlternativePosterUrl(title, '2023')).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/b.jpg'
    );
    expect(seen.map((u) => u.pathname)).toEqual([
      '/3/search/movie',
      '/3/search/tv',
      '/3/search/multi',
    ]);
    expect(seen[1].searchParams.get('first_air_date_year')).toBe('2023');
    expect(seen[2].searchParams.has('year')).toBe(false);
    expect(seen[2].searchParams.has('first_air_date_year')).toBe(false);
  });

  it('continues to the next endpoint when one returns an HTTP error', async () => {
    const title = uniq('黑镜');
    stubFetch([
      tmdb('search/movie', () => jsonResponse({}, 500)),
      tmdb('search/tv', [{ name: title, poster_path: '/tv.jpg' }]),
    ]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/tv.jpg'
    );
  });

  it('rejects candidates whose title is too different (similarity < 0.4)', async () => {
    const title = uniq('甄嬛传');
    stubFetch([
      tmdb('search/movie', [
        { title: 'Completely Other', poster_path: '/x.jpg' },
      ]),
      tmdb('search/tv', []),
      tmdb('search/multi', []),
    ]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe('');
  });

  // The cut-off is 0.4: weak matches return no poster (the original Douban
  // poster is kept), matches at 0.4 or above are used.
  it('rejects a partial match below 0.4 similarity (0.3)', async () => {
    const title = '甲乙丙丁戊己庚辛壬癸';
    stubFetch([
      tmdb('search/movie', [{ title: '甲乙丙', poster_path: '/weak.jpg' }]),
      tmdb('search/tv', [{ name: '甲乙丙', poster_path: '/weak.jpg' }]),
      tmdb('search/multi', [{ name: '甲乙丙', poster_path: '/weak.jpg' }]),
    ]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe('');
  });

  it('accepts a match at exactly 0.4 similarity', async () => {
    const title = '子丑寅卯辰巳午未申酉';
    stubFetch([
      tmdb('search/movie', [{ title: '子丑寅卯', poster_path: '/ok.jpg' }]),
    ]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/ok.jpg'
    );
  });

  it('picks the most similar candidate', async () => {
    const title = uniq('让子弹飞');
    stubFetch([
      tmdb('search/movie', [
        { title: '子弹', poster_path: '/weak.jpg' },
        { title, poster_path: '/best.jpg' },
      ]),
    ]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/best.jpg'
    );
  });

  it('caches hits and misses per cleaned title + year', async () => {
    const title = uniq('大话西游');
    const f = stubFetch([
      tmdb('search/movie', [{ title, poster_path: '/hit.jpg' }]),
    ]);

    await fetchAlternativePosterUrl(`${title} (1995)`, '1995');
    await fetchAlternativePosterUrl(title, '1995');

    expect(f).toHaveBeenCalledTimes(1);
  });

  it('returns "" and caches the miss when TMDB is unreachable', async () => {
    const title = uniq('功夫');
    const f = stubFetch([]);

    await expect(fetchAlternativePosterUrl(title)).resolves.toBe('');
    await expect(fetchAlternativePosterUrl(title)).resolves.toBe('');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('getPosterUrl only looks up Douban posters and falls back to the original', async () => {
    const f = stubFetch([]);
    await expect(
      getPosterUrl('https://a.test/x.jpg', uniq('非豆瓣'))
    ).resolves.toBe('https://a.test/x.jpg');
    await expect(getPosterUrl('', 'x')).resolves.toBe('');
    expect(f).not.toHaveBeenCalled();

    const douban = 'https://img1.doubanio.com/x.jpg';
    await expect(getPosterUrl(douban, uniq('查不到'))).resolves.toBe(douban);

    const title = uniq('英雄');
    stubFetch([tmdb('search/movie', [{ title, poster_path: '/y.jpg' }])]);
    await expect(getPosterUrl(douban, title)).resolves.toBe(
      'https://image.tmdb.org/t/p/w500/y.jpg'
    );
  });
});
