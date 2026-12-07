## Problem

MoonTV on phones and tablets behaves like a website, not an app: no offline screen, no lock-screen controls, the Home Screen app on iOS opens with Safari UI, the next episode starts from a cold network, and the hls.js buffer settings were tuned for live streams. Phase 1 of the TV and mobile plan (Orca item 29).

## Proposed Solution

- Hand-written service worker `public/sw.js` (≈150 lines, no dependency). It caches the app shell only: hashed `/_next/static/` assets (cache-first), icons, manifest and `/offline.html` (stale-while-revalidate). It never intercepts page HTML (network only, offline page as fallback), `/api/*`, video files (m3u8/ts/mp4/…), cross-origin, non-GET or Range requests. Registered as `/sw.js?v=<build version>`; `skipWaiting` + `clients.claim` + deleting every other cache on activate keeps a deploy from serving a stale app. Chosen over next-pwa/workbox: next-pwa is unmaintained, was already disabled here, and its default runtime caching stores pages and API responses, which this change must not do.
- Media Session on the play page: title (with episode), source, poster, play/pause/seek, previous/next episode (hidden at either end), position state.
- Picture-in-picture button, shown only where the browser supports it.
- `appleWebApp` metadata so the iOS/iPadOS Home Screen app opens full screen.
- hls.js buffer settings in `src/lib/hls-config.ts` (values and measurements documented there).
- Next-episode preload: in the last 60 s, fetch the next episode's playlist(s) and first 3 segments into the HTTP cache; skipped with Data Saver, for byte-range playlists and for oversized segments.

## Non-Goals

- No offline playback or download of video.
- No caching of authenticated HTML or API responses.
- No change to ArtPlayer's built-in UI language (still zh-cn tooltips).

## Success Criteria

- Jest pins the SW route table (what is and is not cached), cache versioning, the preload trigger and the preload's network footprint.
- On a local production build in Chrome: the worker activates, an older build's worker and cache are replaced, the cache holds no video or API entries after playback, offline navigation shows the offline page, the PiP button works, Media Session shows Traditional Chinese metadata, and the next episode's first segments come from disk cache.
- `pnpm test:ci` and `pnpm run pages:build` pass.
