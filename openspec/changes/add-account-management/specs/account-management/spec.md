## ADDED Requirements

### Requirement: Server-side permission matrix

Every account action SHALL be authorized on the server by `src/lib/account-policy.ts`: the owner may act on admins and users; admins may reset passwords, disable/enable, delete and force sign-out plain users only; only the owner changes roles and reads the full login history; nobody acts on the owner or on themselves; plain users may do none of it.

#### Scenario: Admin targets another admin

- **WHEN** an admin asks to disable, delete, reset or sign out another admin
- **THEN** the server answers 403 and the database row is unchanged

### Requirement: One-time invite links

Owner and admins SHALL be able to create invite links that expire (default 7 days, 1–30), can be used once, can be revoked while unused, and are stored only as SHA-256 hashes. Opening `/invite/<token>` lets the holder choose a username and password; the account is created and signed in. Open registration stays off.

#### Scenario: Reuse

- **WHEN** an invite that created an account is opened or submitted again, including two submissions at the same time
- **THEN** exactly one account is created and every other attempt gets 410

### Requirement: Self-service password change

Users SHALL be able to change their password by giving the current one. Wrong current passwords count toward the login lockout. A change signs out every other device and keeps the current one signed in. The owner's password stays the PASSWORD env var.

#### Scenario: Other device

- **WHEN** a user changes their password on one device
- **THEN** the session on their other device is rejected on its next request

### Requirement: Login history

Every login attempt in D1 mode SHALL be recorded with time, result and reason, IP (CF-Connecting-IP) and user agent, kept 90 days (pruned on successful logins). Users see their own last 10; the owner sees everyone's.

#### Scenario: Pruning

- **WHEN** a successful login happens
- **THEN** history rows older than 90 days are deleted

### Requirement: Deleting a user removes their data

Deleting a user SHALL remove the account and its play records, favorites and search history, and SHALL keep login history (until pruned) and invites they created.

#### Scenario: Delete

- **WHEN** the owner deletes a user
- **THEN** that user's cookie, password and stored viewing data no longer exist, other users' data is untouched
