## 1. Fixes

- [x] 1.1 F1: segment-safe `matchesPath` in `src/middleware.ts` for public and admin paths. Verify: middleware tests incl. filesystem-driven protected-route test; fail on old code (10 failures).
- [x] 1.2 F2: shared `toSearchResult` in `src/lib/downstream.ts`. Verify: un-skipped page-2 test.
- [x] 1.3 R4: shared `verifySignature` in `src/lib/auth.ts`; `/api/auth/me` verifies it. Verify: auth-routes tests (2 fail on old code).
- [x] 1.4 F3, F4 one-line fixes. Verify: un-skipped tests.

## 2. Test gaps

- [x] 2.1 image-helper 0.4 boundary; config `DOCKER_ENV` disk read. Verify: mutations `< 0.0`, `< 0.5` and `if (false)` now fail tests.
- [x] 2.2 Jest: `modulePathIgnorePatterns` `.next/`, `testTimeout` 30 s. Verify: `jest --no-cache` passes.

## 3. Verification

- [x] 3.1 `pnpm test:ci`, `pnpm build`, `pnpm pages:build` pass.
