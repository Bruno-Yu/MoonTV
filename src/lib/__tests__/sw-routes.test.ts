export {};
// The service worker must only ever cache the app shell. Caching video wastes
// the phone's storage and breaks seeking; caching /api/* or page HTML would
// serve one user's data (or a pre-deploy app) to the next visit. These rules
// are the whole policy, so every category is pinned here.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sw = require('../../../public/sw.js');

const ORIGIN = 'https://moontv.example';
const route = (
  path: string,
  extra: { method?: string; mode?: string; hasRange?: boolean } = {}
) =>
  sw.routeFor(
    { url: path.startsWith('http') ? path : ORIGIN + path, ...extra },
    ORIGIN
  );

describe('service worker route rules', () => {
  it.each([
    '/_next/static/chunks/main-abc123.js',
    '/_next/static/css/app-1f2e.css',
    '/_next/static/media/martian-mono-latin-400-normal.1a2b.woff2',
  ])('caches hashed build asset %s forever (cache-first)', (p) => {
    expect(route(p)).toBe('cache-first');
  });

  it.each([
    '/icons/icon-192x192.png',
    '/favicon.ico',
    '/logo.png',
    '/manifest.json',
    '/offline.html',
  ])('serves shell file %s from cache and refreshes it', (p) => {
    expect(route(p)).toBe('stale-while-revalidate');
  });

  it.each(['/', '/play?source=a&id=1', '/search?q=x', '/login'])(
    'never stores page HTML %s, only falls back offline',
    (p) => {
      expect(route(p, { mode: 'navigate' })).toBe('navigate');
    }
  );

  it.each([
    // API responses: per-user data and live search results.
    '/api/search?q=x',
    '/api/playrecords',
    '/api/favorites',
    '/api/image-proxy?url=https%3A%2F%2Fimg.example%2Fa.jpg',
    '/api',
    // Video and HLS files, same-origin or not.
    '/proxy/video/index.m3u8',
    '/media/ep1.ts',
    '/media/ep1.mp4',
    '/media/seg-1.m4s',
    '/media/enc.key',
    'https://cdn.example/share/abc/index.m3u8',
    'https://cdn.example/20240101/seg0001.ts',
    'https://cdn.example/movie.mp4',
    // Anything cross-origin (posters, CDNs).
    'https://img.example/poster.jpg',
    // Router data and other non-shell requests.
    '/play?source=a&id=1&_rsc=xyz',
    '/_next/image?url=x&w=256&q=75',
    '/sw.js?v=abc',
  ])('does not intercept %s', (p) => {
    expect(route(p)).toBe('bypass');
  });

  it('does not intercept a navigation to an API URL or a video file', () => {
    expect(route('/api/logout', { mode: 'navigate' })).toBe('bypass');
    expect(route('/media/ep1.mp4', { mode: 'navigate' })).toBe('bypass');
  });

  it('does not intercept non-GET or Range requests', () => {
    expect(route('/_next/static/chunks/a.js', { method: 'POST' })).toBe(
      'bypass'
    );
    expect(route('/_next/static/chunks/a.js', { hasRange: true })).toBe(
      'bypass'
    );
  });

  it('does not intercept a malformed URL', () => {
    expect(sw.routeFor({ url: 'not a url' }, ORIGIN)).toBe('bypass');
  });

  it('does not mistake a lookalike path for /api', () => {
    expect(route('/apidocs.png', { mode: 'navigate' })).toBe('navigate');
  });
});

describe('what goes into the cache', () => {
  const res = (
    status: number,
    type: string,
    cacheControl?: string
  ): Partial<Response> => ({
    ok: status >= 200 && status < 300,
    status,
    type: type as ResponseType,
    headers: new Headers(cacheControl ? { 'Cache-Control': cacheControl } : {}),
  });

  it('stores a complete same-origin 200', () => {
    expect(sw.isCacheableResponse(res(200, 'basic'))).toBe(true);
    expect(
      sw.isCacheableResponse(
        res(200, 'basic', 'public, max-age=31536000, immutable')
      )
    ).toBe(true);
  });

  it.each([
    ['a 404 after a deploy removed the file', res(404, 'basic')],
    ['a partial 206', res(206, 'basic')],
    ['an opaque cross-origin response', res(200, 'opaque')],
    ['a CORS response', res(200, 'cors')],
    ['no-store', res(200, 'basic', 'no-store')],
    ['private', res(200, 'basic', 'private, max-age=60')],
  ])('refuses %s', (_label, r) => {
    expect(sw.isCacheableResponse(r)).toBe(false);
  });

  it('refuses a missing response', () => {
    expect(sw.isCacheableResponse(undefined)).toBe(false);
  });
});

describe('cache versioning', () => {
  it('names the cache after the build version', () => {
    expect(sw.cacheNameFor('abc1234-x1')).toBe('moontv-shell-abc1234-x1');
    expect(sw.cacheNameFor('')).toBe('moontv-shell-dev');
  });

  it('deletes older builds and the leftover next-pwa caches on activate', () => {
    const current = sw.cacheNameFor('new');
    expect(
      sw.staleCacheNames(
        [
          'moontv-shell-old',
          current,
          'workbox-precache-v2-https://moontv.example/',
          'start-url',
          'next-data',
        ],
        current
      )
    ).toEqual([
      'moontv-shell-old',
      'workbox-precache-v2-https://moontv.example/',
      'start-url',
      'next-data',
    ]);
  });

  it('precaches the offline page', () => {
    expect(sw.PRECACHE_URLS).toContain(sw.OFFLINE_URL);
    expect(sw.OFFLINE_URL).toBe('/offline.html');
  });
});
