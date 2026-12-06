## Problem

The test baseline (change `add-test-baseline-and-ci`) and an independent Antigravity review confirmed these defects:

- **F1 (security):** the middleware decides public paths with `startsWith`, so `/api/searchhistory` matches the public `/api/search` and skips login. The route trusts the username in the cookie, so anyone can read, add or clear any user's search history with `auth={"username":"<victim>"}`.
- **F2 (playback):** search pages 2+ collect m3u8 links across all `$$$`-separated play sources instead of picking one like page 1, so a title with two 12-episode sources shows 24 episodes and "episode 13" plays the second source.
- **R4 (security):** `/api/auth/me` skips the middleware and does not verify the cookie signature, so a forged cookie reveals who the owner and admins are. `auth-routes.test.ts` asserted this behavior.
- **F3:** `/api/register` sets the auth cookie without `HttpOnly`/`Secure`, unlike `/api/login`.
- **F4:** D1 search history orders only by `created_at` (ms); entries saved in the same millisecond tie.
- Review R1/R5: two test gaps (the 0.4 poster similarity cut-off and the `DOCKER_ENV` disk read were never asserted) and a Jest Haste warning after `next build`.

## Proposed Solution

1. Match public and admin paths per segment: `base` matches `base` and `base/...` only; entries ending in `/` (like `/icons/`) stay directory prefixes.
2. One `toSearchResult()` mapper used for every search page.
3. Move `verifySignature` to `src/lib/auth.ts`; middleware and `/api/auth/me` both use it with the same rules (localstorage: `HMAC(PASSWORD, PASSWORD)`; database: `HMAC(username, PASSWORD)`). Unsigned or wrongly signed cookies get `{ authenticated: false }`.
4. F3: add `httpOnly: true, secure: true` to the register cookie (same options as login). F4: add `id DESC` as the tie-breaker in both history queries.
5. Tests: un-skip F1–F4 tests; add a filesystem-driven test that every non-public API route rejects missing and forged cookies; assert the 0.4 boundary (0.3 rejected, 0.4 accepted) and that `DOCKER_ENV=true` reads `config.json` from disk. Jest: ignore `.next/`, raise `testTimeout` for cold-cache CI runs.

## Non-Goals

- F5 (`titleSimilarity` repeated characters) and F6 (Redis plaintext passwords) stay as recorded; neither is a clearly safe one-liner.
- No change to which paths are public.

## Success Criteria

- The previously skipped F1–F4 tests and the new R4/R1 tests pass; each fails on the pre-fix code.
- `pnpm test:ci`, `pnpm build` and `pnpm pages:build` pass.

## Impact

- Affected specs: `auth` (modified), `video-search` (modified)
- Affected code: `src/middleware.ts`, `src/lib/auth.ts`, `src/app/api/auth/me/route.ts`, `src/app/api/register/route.ts`, `src/lib/downstream.ts`, `src/lib/d1.db.ts`, `jest.config.js`, tests.
