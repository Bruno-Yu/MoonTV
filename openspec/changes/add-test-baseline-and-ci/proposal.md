## Problem

Bruno is about to redesign MoonTV's whole UI. Today the project has 14 tests in 3 files, and they cover about 7% of lines in `src/lib`, `src/app/api` and `src/middleware.ts`. Most of the behavior the redesign must keep — search aggregation, auth cookies, storage adapters, the poster fallback, playback URL parsing, the API routes — has no test, and nothing runs the tests automatically. A redesign that touches shared code could break any of these without anyone noticing until production.

## Proposed Solution

Add tests and test tooling only. No runtime behavior changes.

1. **Tooling**: keep the existing Jest 27 + `next/jest` setup. Add shared test helpers (Edge `Request`/`Response` globals for route tests, a cookie builder that signs with HMAC like `/api/login`, a fetch stub that serves fixture upstream responses, an in-memory SQLite D1 binding via `sql.js`, a fake Redis client). Add coverage collection for `src/lib`, `src/app/api` and `src/middleware.ts`, and a `pnpm test:ci` script that runs lint, typecheck and all tests with coverage and a coverage floor.
2. **Lib unit tests**: `downstream` (search parsing, multi-page merge, episode URL extraction, detail parsing incl. special sources), `image-helper` (title cleaning, similarity, TMDB fallback order and cache), `config` (config.json → sources, disabled sources, cache time, DB-mode merge), `auth`, `rate-limit`, `db` (DbManager key format, toggleFavorite), `redis.db`, `d1.db` (real SQL against SQLite), `db.client` (localStorage mode and API mode), `fetchVideoDetail`, `utils`, `middleware`.
3. **API integration tests**: every route under `src/app/api` called through its exported handler with mocked upstream fetch and storage; no real network.
4. **CI**: `.github/workflows/ci.yml` runs `pnpm test:ci` on pull requests and pushes to `main`.

## Non-Goals

- No fixes to bugs found by the tests unless the fix is a clearly safe one-liner. Bugs are recorded in the report instead; tests that would fail on them are written against the intended behavior and marked `it.skip` with a `BUG:` note.
- No tests for React pages/components the redesign will replace.
- No change to Edge Runtime or Cloudflare Pages build. Test-only code is never imported by app code.
- No secrets in tests or fixtures. The TMDB key is never asserted; TMDB calls are stubbed.

## Success Criteria

- `pnpm test:ci` passes locally and in CI.
- Coverage on `src/lib` + `src/app/api` + `src/middleware.ts` (excluding generated `runtime.ts` and the client-only `tv-bridge.ts`/`cron.ts`) rises from about 7% lines to at least 80% lines, enforced by a coverage threshold.
- Each test fails when the business rule it names changes (checked by mutating the rule locally on a sample of tests).

## Impact

- Affected specs: `quality-gate` (new)
- Affected code: none at runtime.
  - New: `test/` helpers, `src/**/__tests__/*.test.ts`, `.github/workflows/ci.yml`
  - Modified: `package.json` (scripts, devDependency `sql.js`), `jest.config.js` (coverage settings)
