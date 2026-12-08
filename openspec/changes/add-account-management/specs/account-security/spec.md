## ADDED Requirements

### Requirement: Passwords are stored with a salted slow hash

In D1 mode the system SHALL store user passwords as PBKDF2-SHA256 with a per-user random salt and the iteration count stored with the hash, and SHALL compare hashes in constant time.

#### Scenario: Legacy hash upgrade

- **WHEN** a user whose stored hash is the legacy `HMAC(password, password)` logs in with the right password
- **THEN** the login succeeds and the stored hash is replaced by a PBKDF2 hash that accepts the same password

### Requirement: Revocation applies to existing sessions

Banning, demoting, deleting a user, changing their password or forcing sign-out SHALL make every cookie issued before the change fail on its next request. Another isolate MAY accept it for at most 5 seconds.

#### Scenario: Banned user's cookie

- **WHEN** an admin bans a signed-in user
- **THEN** the user's next request with the old cookie is rejected (401 for APIs, redirect to /login for pages) and the user cannot log in

#### Scenario: Demotion with a stale config cache

- **WHEN** an admin is demoted and logs in again on an isolate whose admin_config cache still lists them as admin
- **THEN** admin APIs refuse them, because the role is read from D1

### Requirement: Sessions expire

Session cookies SHALL expire after 3 days without use, SHALL be renewed by the middleware once per day of use, and SHALL never outlive 30 days from login. Cookies without an expiry (pre-2026-12 format) SHALL be rejected.

#### Scenario: Day-old session

- **WHEN** a request carries a valid cookie issued more than 24 hours ago
- **THEN** the response sets a renewed cookie whose expiry is 3 days from now, keeping the original login time

### Requirement: Login attempts are throttled across isolates

The system SHALL record failed logins in D1 per username and per IP, lock a username after 5 failures and an IP after 20 failures within 15 minutes, for 1 minute doubling per further failure up to 60 minutes, and SHALL refuse login (429 with Retry-After) during a lock even with the right password.

#### Scenario: Lockout

- **WHEN** 5 wrong passwords for one username arrive through 5 different isolates
- **THEN** the 6th attempt, with the right password, gets 429 with Retry-After 60

### Requirement: Schema changes migrate production in place

Every schema change SHALL be applied at runtime idempotently and be safe when several isolates run it at once; one-off data backfills SHALL run once (recorded in `schema_meta`).

#### Scenario: Existing database

- **WHEN** the new code first touches a database with the old `users` table and roles in admin_config
- **THEN** the new columns exist, roles and bans are copied once, and a later run does not overwrite later changes

### Requirement: Session cookies use a dedicated secret

Session cookies SHALL be signed with `SESSION_SECRET` when set, otherwise with a 256-bit secret the server generates once and stores in D1. The owner's PASSWORD SHALL NOT be used, and the secret SHALL NOT appear in logs or API responses.

#### Scenario: Cookie signed with PASSWORD

- **WHEN** a request carries a cookie whose signature was made with the owner's PASSWORD
- **THEN** it is rejected

### Requirement: State-changing requests come from this site

API requests other than GET/HEAD/OPTIONS SHALL be refused (403) when `Sec-Fetch-Site` is present and not `same-origin`/`none`, or when `Origin` names another host.

#### Scenario: Request from a sibling subdomain

- **WHEN** a page on another subdomain posts to `/api/admin/user` with the owner's cookie
- **THEN** the middleware answers 403 and nothing changes
