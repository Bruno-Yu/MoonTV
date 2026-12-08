## Layer 1 — security (`Bruno-Yu/acct-1-security`)

- [x] 1.1 `src/lib/password.ts`: PBKDF2-SHA256, salt, stored parameters, legacy verify + rehash, constant-time compare.
- [x] 1.2 `src/lib/d1.schema.ts`: shared schema, idempotent runtime migration, role backfill; `schema.sql`, `migrations/0001_account_security.sql`.
- [x] 1.3 `src/lib/session.ts`: v2 cookie, 3-day idle / 30-day absolute, sliding renewal; middleware + `/api/auth/me` + admin routes use it.
- [x] 1.4 `src/lib/account.store.ts`: session state (5 s cache), revocation writes, D1 throttle; `/api/admin/user` writes role/ban to D1.
- [x] 1.5 `src/lib/login-throttle.ts` + `/api/login` lockout (429 + Retry-After), login page message.
- [x] 1.6 Tests: `password`, `login-throttle`, `account-security` (D1 end to end).
- [x] 1.7 `pnpm test:ci`, `pnpm run pages:build`.

## Layer 2 — management (`Bruno-Yu/acct-2-management`)

- [x] 2.1 Invites (hashed, single use, expiring, revocable) and `/invite/<token>`.
- [x] 2.2 Account APIs: list, add, reset password, disable/enable, delete, promote/demote, force sign-out; permission matrix.
- [x] 2.3 Self-service: change password, recent logins.
- [x] 2.4 Login history (90 days, pruned).
- [x] 2.5 `/admin` user management UI (zh-Hant, Marquee) and `/account` page.
- [x] 2.6 Tests: authorization matrix, invite flow.
- [x] 2.7 `pnpm test:ci`, `pnpm run pages:build`, browser walkthrough on local D1.
- [ ] 2.8 Bruno: deploy decision; after deploy every user signs in once (old cookies are rejected).
