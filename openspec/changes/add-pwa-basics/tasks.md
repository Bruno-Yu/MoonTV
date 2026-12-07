## 1. Tests first

- [x] 1.1 `sw-routes.test.ts`: route table, cacheable responses, cache versioning.
- [x] 1.2 `next-episode-preload.test.ts`: trigger window, playlist parsing, fetch footprint.
- [x] 1.3 `media-session.test.ts`, `hls-config.test.ts`, middleware public paths.

## 2. Implementation

- [x] 2.1 `public/sw.js`, `public/offline.html`, `ServiceWorkerRegister`, build version in `next.config.js`, middleware lets `/sw.js` and `/offline.html` through.
- [x] 2.2 Media Session, PiP button, hls config, next-episode preload in the play page.
- [x] 2.3 `appleWebApp` metadata in the root layout.

## 3. Verification

- [x] 3.1 `pnpm test:ci`, `pnpm run pages:build`.
- [x] 3.2 Real browser on a local production build (127.0.0.1, localstorage mode, muted).
- [ ] 3.3 Bruno: iPhone Home Screen install, lock-screen controls on a phone.
