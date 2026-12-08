## Problem

Bruno wants to share MoonTV (production: Cloudflare Pages + D1, multi-user mode, Cloudflare Access in front) with a few friends. The account code was written for a single trusted user and is not safe for that:

- Passwords are stored as `HMAC-SHA256(password, key=password)`: unsalted and fast, so a leaked `users` table is cracked offline in seconds, and two friends with the same password have the same hash.
- The session cookie is `HMAC(username, PASSWORD)` with a timestamp nobody checks: it never expires server-side, and banning, demoting or deleting a user does not affect cookies already issued.
- Role and ban status live only in the `admin_config` JSON, cached per Edge isolate, so a ban or demotion made in one isolate is invisible to the others until they restart.
- The only login throttle is an in-memory per-isolate counter (5/min/IP), which an attacker spreads across isolates.
- There is no way to invite a friend without opening registration to everyone, no password change, no login history, and the `/admin` screen is the old pre-Marquee one.

## Proposed Solution

Two stacked layers (local branches; Bruno decides on shipping):

**Layer 1 — `Bruno-Yu/acct-1-security` (must-have)**

1. Passwords: PBKDF2-SHA256 via Web Crypto, 16-byte random salt per user, 100,000 iterations (the maximum Cloudflare Workers accepts; ≈12 ms CPU, login only). Stored as `pbkdf2-sha256$iter$salt$hash`. Legacy hashes are verified once on login and rehashed; comparisons are constant time (also the owner's env password).
2. Revocation: `users.session_version` in D1. Cookies (v2) carry it and are signed over `v2|username|sv|iat|exp`. The middleware (and `/api/auth/me`, admin routes) reject a cookie whose user is missing, disabled or has a different version. Ban, demotion, password change (and in layer 2 delete / force sign-out) bump it. Session state is cached per isolate for 5 s and dropped at once on local writes; cookie issuing always reads fresh.
3. Lifetime: 3-day idle expiry with daily sliding renewal in the middleware, 30-day absolute limit. Old v1 cookies are rejected (everyone logs in once after deploy).
4. `users` becomes the source of truth for `role` and `disabled` (copied once from `admin_config` by a guarded runtime migration); admin routes take the caller's role from D1.
5. Login throttling in D1 (`auth_throttle`): per username 5 failures / 15 min, per IP 20; lock 1 min doubling to 60 min; checked before the password; success clears the username counter. The in-memory limiter stays as first line.

**Layer 2 — `Bruno-Yu/acct-2-management`** (stacked on layer 1)

- `/admin` (owner/admin): users with role, status, created, last login; reset password (one-time generated password, shown once), disable/enable, delete (confirmation; removes play records, favorites, search history), promote/demote (owner only), force sign-out; invite links; direct add; full login history (owner only).
- `/invite/<token>` (public, rewritten by the middleware to the static `/invite` page): sign up with a one-time invite.
- `/account` (everyone): profile, password change, own recent logins, sign out.
- APIs: `GET/POST /api/admin/user`, `GET/POST /api/admin/invites`, `GET /api/admin/logins`, `GET/POST /api/invite`, `GET /api/account`, `POST /api/account/password`.
- Admin API rate limit raised from 10 to 60 requests/min/IP: the management page makes 3 calls per load and reloads after each action.
- The old `/admin` site-settings form is replaced; it read and wrote the config from the browser through server-only storage and did not work in D1 mode.

**Layer 3 — `Bruno-Yu/acct-3-hardening`** (stacked on layer 2; fixes the 2026-12-08 cross-vendor security review, F1–F11, and the module-scope config read)

- Sessions are signed with a dedicated secret: `SESSION_SECRET` if set, else a 256-bit secret generated once and stored in D1 `server_secrets` (INSERT OR IGNORE, then read back). Never derived from the owner PASSWORD; never logged or returned.
- Invite redemption succeeds only when the D1 batch actually flipped `used_at` (meta.changes), so one of two concurrent same-name redemptions wins.
- Lockout: counted per (username, IP) plus per IP; IP only from CF-Connecting-IP; the window runs from the later of last failure and lock end, so backoff reaches 32/60 min; one atomic UPSERT per key; old unlocked rows pruned.
- D1 mode: `/api/register` refused, `setAllowRegister` refused.
- No enumeration: members get one 403 before any lookup; login spends the same PBKDF2 work for unknown users, the owner and legacy hashes; disabled accounts are not rehashed.
- User-data routes verify the session themselves; admin and password routes re-read D1 (`fresh`); add-user clears its negative cache.
- Middleware refuses cross-site state-changing API requests (Sec-Fetch-Site / Origin); `/api/admin/reset` is POST-only and owner-only; account operations in D1 mode do not write admin_config from unauthenticated paths.
- `config.ts` no longer reads storage at module scope (forbidden on Workers): routes call `ensureConfigLoaded()` per request (30 s cache, `fresh` for writers), and loading never writes.
- Password ≤ 256 and login username ≤ 64 characters; owner name protected case/width-insensitively; logout bumps the session version (owner's lives in schema_meta); invite status via POST body; `Referrer-Policy: no-referrer` on invite pages; login redirect limited to same-site paths; login history filtered from the account's creation time.

## Migration

Runtime and idempotent (`src/lib/d1.schema.ts`): `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN` only when `PRAGMA table_info` lacks it (a concurrent "duplicate column" is ignored), one-off backfill guarded by `schema_meta`. `schema.sql` describes a fresh database; `migrations/0001_account_security.sql` and `0002_account_management.sql` are the optional manual equivalents. Schema readiness is a per-isolate boolean, not a shared Promise: Workers must not await one request's I/O promise from another request (found on the local wrangler run, where it hung requests).

## Non-Goals

- Redis mode gets the new cookie format and expiry, but not D1 revocation or the D1 throttle (no production use).
- localstorage (single password) mode is unchanged.
- No email, no 2FA (Cloudflare Access already requires an email login).

## Success Criteria

- Tests that fail on the old code: legacy hash upgrade, a banned user's existing cookie rejected (same and other isolate), demotion not undone by a stale config cache, lockout after N failures across isolates, migration of an old-schema database.
- `pnpm test:ci` and `pnpm run pages:build` pass on each layer.
- Browser walkthrough on a local production build with a real local D1 (wrangler/miniflare).
