/* eslint-disable no-restricted-globals */
/**
 * MoonTV service worker — caches the app shell only.
 *
 * Cached: hashed build assets under /_next/static/ (JS, CSS, fonts), icons,
 * the manifest and the offline fallback page.
 * Never cached: page HTML (it may be per-user / behind login), /api/*, video
 * (m3u8, ts, mp4 …), anything cross-origin, non-GET and Range requests.
 *
 * Staleness: the page registers /sw.js?v=<build version>. Every deploy has a
 * new version, so the browser installs a new worker, which activates at once
 * (skipWaiting + clients.claim) and deletes every older cache. HTML always
 * comes from the network, so a deploy is visible on the next navigation.
 *
 * Plain JS on purpose (no bundler step for /public); the route rules are also
 * exported for Jest when this file is loaded as a CommonJS module.
 */

var CACHE_PREFIX = 'moontv-shell-';
var OFFLINE_URL = '/offline.html';
var PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.json',
  '/icons/icon-192x192.png',
  '/logo.png',
];

// Media and HLS key files: never intercepted, whatever their origin.
var MEDIA_PATH =
  /\.(m3u8|m3u|ts|m4s|mp4|m4v|m4a|mkv|webm|flv|mov|aac|mp3|key)$/i;

var SHELL_FILES = ['/favicon.ico', '/logo.png', '/manifest.json', OFFLINE_URL];

/**
 * Decide how the worker handles a request.
 * @param {{url: string, method?: string, mode?: string, hasRange?: boolean}} req
 * @param {string} origin  the worker's own origin
 * @returns {'bypass' | 'navigate' | 'cache-first' | 'stale-while-revalidate'}
 */
function routeFor(req, origin) {
  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return 'bypass';
  }
  if ((req.method || 'GET') !== 'GET') return 'bypass';
  if (req.hasRange) return 'bypass';
  if (url.origin !== origin) return 'bypass';
  if (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0) {
    return 'bypass';
  }
  if (MEDIA_PATH.test(url.pathname)) return 'bypass';
  if (url.pathname === '/sw.js') return 'bypass';

  // Page loads: network only (never stored), offline page as the fallback.
  if (req.mode === 'navigate') return 'navigate';

  // Content-hashed build output (JS, CSS, fonts): safe to keep forever.
  if (url.pathname.indexOf('/_next/static/') === 0) return 'cache-first';

  if (
    url.pathname.indexOf('/icons/') === 0 ||
    SHELL_FILES.indexOf(url.pathname) !== -1
  ) {
    return 'stale-while-revalidate';
  }

  // Everything else (RSC payloads, /_next/image, other pages fetched by the
  // router, …) goes straight to the network.
  return 'bypass';
}

/** Only complete, same-origin, storable responses go into the cache. */
function isCacheableResponse(res) {
  if (!res || !res.ok || res.status !== 200) return false;
  if (res.type !== 'basic') return false;
  var cc = (res.headers && res.headers.get('Cache-Control')) || '';
  if (/no-store|private/i.test(cc)) return false;
  return true;
}

function cacheNameFor(version) {
  return CACHE_PREFIX + (version || 'dev');
}

/**
 * Caches to delete on activate: older builds of this worker, and the
 * workbox / next-pwa caches left by the /sw.js this site shipped in 2025.
 * Nothing else on this origin uses Cache Storage.
 */
function staleCacheNames(names, current) {
  return names.filter(function (n) {
    return n !== current;
  });
}

if (typeof module === 'object' && module.exports) {
  module.exports = {
    routeFor: routeFor,
    isCacheableResponse: isCacheableResponse,
    cacheNameFor: cacheNameFor,
    staleCacheNames: staleCacheNames,
    PRECACHE_URLS: PRECACHE_URLS,
    OFFLINE_URL: OFFLINE_URL,
  };
} else {
  var VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
  var CACHE_NAME = cacheNameFor(VERSION);

  self.addEventListener('install', function (event) {
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then(function (cache) {
          // cache: 'reload' skips the HTTP cache so a deploy never precaches
          // an old copy.
          return cache.addAll(
            PRECACHE_URLS.map(function (u) {
              return new Request(u, { cache: 'reload' });
            })
          );
        })
        .then(function () {
          return self.skipWaiting();
        })
    );
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(
      caches
        .keys()
        .then(function (names) {
          return Promise.all(
            staleCacheNames(names, CACHE_NAME).map(function (n) {
              return caches.delete(n);
            })
          );
        })
        .then(function () {
          if (self.registration.navigationPreload) {
            return self.registration.navigationPreload.enable();
          }
        })
        .then(function () {
          return self.clients.claim();
        })
    );
  });

  var putInCache = function (request, response) {
    if (!isCacheableResponse(response)) return Promise.resolve();
    var copy = response.clone();
    return caches.open(CACHE_NAME).then(function (cache) {
      return cache.put(request, copy);
    });
  };

  self.addEventListener('fetch', function (event) {
    var request = event.request;
    var route = routeFor(
      {
        url: request.url,
        method: request.method,
        mode: request.mode,
        hasRange: request.headers.has('range'),
      },
      self.location.origin
    );

    if (route === 'bypass') return;

    if (route === 'navigate') {
      event.respondWith(
        Promise.resolve(event.preloadResponse)
          .then(function (preloaded) {
            return preloaded || fetch(request);
          })
          .catch(function () {
            return caches.match(OFFLINE_URL).then(function (offline) {
              return (
                offline ||
                new Response('離線中', {
                  status: 503,
                  headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                })
              );
            });
          })
      );
      return;
    }

    if (route === 'cache-first') {
      event.respondWith(
        caches.match(request).then(function (hit) {
          if (hit) return hit;
          return fetch(request).then(function (res) {
            event.waitUntil(putInCache(request, res));
            return res;
          });
        })
      );
      return;
    }

    // stale-while-revalidate
    event.respondWith(
      caches.match(request).then(function (hit) {
        var network = fetch(request).then(function (res) {
          event.waitUntil(putInCache(request, res));
          return res;
        });
        if (hit) {
          event.waitUntil(network.catch(function () {}));
          return hit;
        }
        return network;
      })
    );
  });
}
