## MODIFIED Requirements

### Requirement: Every search page is parsed the same way

`searchFromApi` SHALL map items from every result page with the same parser: when `vod_play_url` has several `$$$`-separated play sources, only the source with the most m3u8 episodes is used.

#### Scenario: Two play sources on page 2

- **WHEN** an item on page 2 has two play sources with 2 episodes each
- **THEN** its `episodes` list has 2 entries, not 4
