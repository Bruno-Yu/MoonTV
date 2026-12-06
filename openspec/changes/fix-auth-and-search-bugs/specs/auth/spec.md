## MODIFIED Requirements

### Requirement: Public paths are matched by whole path segments

The middleware SHALL treat a request as public only when its path equals a public entry or continues it with `/`. Entries ending in `/` are directory prefixes.

#### Scenario: Look-alike path

- **WHEN** an unauthenticated request asks for `/api/searchhistory`
- **THEN** the middleware responds 401, even though `/api/search` is public

#### Scenario: Sub-path of a public route

- **WHEN** an unauthenticated request asks for `/api/search/one?q=x&resourceId=a`
- **THEN** the middleware lets it through

### Requirement: /api/auth/me verifies the cookie signature

`GET /api/auth/me` SHALL report `authenticated: true` only for a cookie whose signature the middleware would accept, and SHALL report `{ authenticated: false }` otherwise.

#### Scenario: Forged owner cookie

- **WHEN** the cookie is `{"username":"<owner>","signature":"x"}`
- **THEN** the response is `{ "authenticated": false }` and no role is revealed
