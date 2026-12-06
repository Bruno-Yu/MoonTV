## Purpose

Prevent provider fallback catalogs from appearing as search matches so MoonTV can report a truthful empty state.

## ADDED Requirements

### Requirement: Provider rows match the requested title
The search pipeline SHALL retain parsed provider rows only when the normalized title contains the normalized query, or a nontrivial normalized title is contained by the query. Normalization SHALL convert Traditional Chinese to Simplified Chinese, lowercase Latin text, and remove whitespace and punctuation.

#### Scenario: Nonsense query removes fallback catalog
- **WHEN** query `zzqqxxnotfound` produces provider rows titled `斗破苍穹` and `庆余年`
- **THEN** both rows are removed and the provider contributes an empty result

#### Scenario: Traditional query matches Simplified title
- **WHEN** query `進擊的巨人` produces a row titled `进击的巨人 第四季`
- **THEN** the row is retained

#### Scenario: Punctuation and case do not prevent match
- **WHEN** query `Spider Man` produces a row titled `SPIDER-MAN：英雄归来`
- **THEN** the row is retained

### Requirement: Empty aggregate is not cached
The search route SHALL return an empty result array with `Cache-Control: no-store` when every provider row is absent or filtered out.

#### Scenario: All providers are irrelevant
- **WHEN** every provider returns only irrelevant fallback rows
- **THEN** `/api/search` responds with `results: []` and `Cache-Control: no-store`
