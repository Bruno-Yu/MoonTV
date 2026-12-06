## ADDED Requirements

### Requirement: One command runs the full quality gate

The project SHALL provide `pnpm test:ci`, which runs lint, typecheck, and every Jest test with coverage, and exits non-zero if any of them fails or coverage drops below the configured floor.

#### Scenario: Clean tree

- **WHEN** `pnpm test:ci` runs on a clean checkout after `pnpm install`
- **THEN** lint, typecheck and all tests pass and the coverage summary is printed

#### Scenario: A core rule changes

- **WHEN** a business rule under test changes (for example the search route stops skipping disabled sources)
- **THEN** at least one test fails and `pnpm test:ci` exits non-zero

### Requirement: Tests never reach the network

Tests SHALL stub `fetch` for every upstream (video sources, TMDB, Douban) and SHALL NOT contain any real API key or secret.

#### Scenario: Unstubbed request

- **WHEN** code under test calls `fetch` for a URL the test did not stub
- **THEN** the stub throws and the test fails

### Requirement: CI runs the gate

The repository SHALL contain `.github/workflows/ci.yml` that runs `pnpm test:ci` on every pull request and on every push to `main`.

#### Scenario: Pull request

- **WHEN** a pull request is opened or updated
- **THEN** the CI job installs dependencies with the lockfile and runs `pnpm test:ci`
