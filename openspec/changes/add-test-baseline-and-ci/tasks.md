## 1. Test tooling (branch `Bruno-Yu/test-1-tooling`)

- [x] 1.1 Record baseline coverage. Verify: numbers in the report.
- [x] 1.2 Add `test/helpers` (edge globals, signed cookie, fetch stub, sql.js D1, fake Redis) and coverage config; add `test:ci`. Verify: `pnpm test:ci` passes with existing tests.

## 2. Lib unit tests (branch `Bruno-Yu/test-2-lib`)

- [x] 2.1 downstream, image-helper, config, utils, fetchVideoDetail. Verify: `pnpm test src/lib`.
- [x] 2.2 auth, rate-limit, middleware. Verify: `pnpm test middleware`.
- [x] 2.3 Storage: db, redis.db, d1.db (SQLite), db.client. Verify: `pnpm test db`.

## 3. API integration tests (branch `Bruno-Yu/test-3-api`)

- [ ] 3.1 Public routes: search, search/one, search/resources, detail, image-proxy, douban, server-config. Verify: `pnpm test api`.
- [ ] 3.2 Auth routes: login, logout, register, auth/me. Verify: `pnpm test api`.
- [ ] 3.3 User data and admin routes: favorites, playrecords, searchhistory, migrate, d1-health, admin/*. Verify: `pnpm test api`.
- [ ] 3.4 Raise coverage threshold to the reached level (floor). Verify: `pnpm test:ci`.

## 4. CI (branch `Bruno-Yu/test-4-ci`)

- [ ] 4.1 Add `.github/workflows/ci.yml`. Verify: YAML lints; `pnpm test:ci` passes locally.
