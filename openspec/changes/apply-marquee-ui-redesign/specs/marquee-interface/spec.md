## Purpose

Define MoonTV's real-data-driven Marquee web interface and its accessible fallback behavior without changing public data contracts.

## ADDED Requirements

### Requirement: Real data drives visual content
The interface SHALL render continue-watching, favorites, hot lists, search counts, source labels, episode counts, and detail metadata only from existing storage or API responses. It MUST NOT render fabricated ratings, latency, quality, schedules, cast, recommendations, or update claims.

#### Scenario: Unsupported metadata is absent
- **WHEN** a search or detail response omits a rating, schedule, cast, latency, or quality value
- **THEN** the interface omits that label and preserves the surrounding layout

### Requirement: Missing posters use a text cover
The interface SHALL replace a missing or failed poster image with a deterministic typeset cover containing the real title and available metadata.

#### Scenario: Empty poster URL
- **WHEN** a card receives title `海邊的曼徹斯特`, year `2016`, and an empty poster URL
- **THEN** it renders an accessible text cover labeled for `海邊的曼徹斯特` without changing the poster aspect ratio

#### Scenario: Poster request fails
- **WHEN** a poster image emits a load error
- **THEN** the same card switches to its text cover fallback

### Requirement: Search results paginate predictably
The search interface SHALL default to aggregated results, SHALL paginate groups deterministically, and SHALL reset to page one after query, mode, or filter changes.

#### Scenario: Twelve groups on a five-item page
- **WHEN** twelve aggregated groups are paginated with page size five and page two is selected
- **THEN** groups six through ten are returned and the page count is three

### Requirement: Accessible dark shell
The interface SHALL provide visible keyboard and remote focus, semantic interactive controls, non-color active labels, reduced-motion behavior, and readable contrast on the dark Marquee palette.

#### Scenario: Keyboard navigation
- **WHEN** a user tabs through header, cards, pagination, episode, and source controls
- **THEN** every focused control has a visible amber focus indicator and an accessible name

### Requirement: Existing platform contracts remain stable
The interface MUST preserve route response shapes, URL query parameters, persisted storage keys, TV bridge messages, and Android companion source files.

#### Scenario: Companion boundary
- **WHEN** the Marquee web changes are applied
- **THEN** `MoonTV-Android/` contains no change and existing web playback/search URLs remain valid
