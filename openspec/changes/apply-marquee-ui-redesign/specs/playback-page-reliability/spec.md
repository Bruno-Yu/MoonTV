## Purpose

Ensure the playback page can render safely in development and production when search parameters or upstream detail fields are incomplete.

## ADDED Requirements

### Requirement: Playback server rendering is null-safe
The playback route SHALL NOT throw during server rendering when browser-only search state is unavailable or when optional upstream detail fields are absent.

#### Scenario: Production request with valid identifiers
- **WHEN** a production server receives `/play?source=dyttzy&id=75860`
- **THEN** it returns a rendered response without a TypeError before client hydration

#### Scenario: Missing optional detail title
- **WHEN** detail data omits its title field
- **THEN** the client uses the URL fallback title or an empty title without calling a string method on `undefined`

### Requirement: Invalid playback input fails visibly
The playback page SHALL surface a user-facing error for missing required identifiers or unusable episode data instead of crashing.

#### Scenario: No source, id, or title
- **WHEN** the playback route has no source, id, or title query value
- **THEN** it renders the existing missing-parameter error state
