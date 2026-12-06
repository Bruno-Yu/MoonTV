## Context

MoonTV is a Next.js 14 App Router application deployed through `@cloudflare/next-on-pages`, with Edge search/detail routes, localStorage/Redis/D1 user data, client-side Artplayer playback, and a separate Android companion project. The redesign must preserve existing API/query/storage contracts and remain usable by keyboard and TV remote. The current source has no complete metadata or source-probe system, so the visual handoff must be bound to real fields and omit unavailable claims.

## Design Source

- Source: `/Users/bruno-admin/.orca/bots/mini-eve/reports/moontv-redesign/moontv-redesign.html`, Direction A `.A` CSS and `A.*` render functions, obtained 2026-12-06; supporting notes are `design-notes.md` in the same folder.
- Cache: `.spectra/design-cache/apply-marquee-ui-redesign/moontv-redesign.html` (local and gitignored).

| Element | Exact value |
| --- | --- |
| Page/surface colors | `#0A0A0C`, `#121216`, `#1A1A20`, `#24242C` |
| Text colors | `#F3EFE6`, `#A39E94`, `#66625B` |
| Accent / accent ink | `#FFB23F` / `#1C1200` |
| Status colors | `#5BE3A0`, `#FF6A55` |
| Lines | `rgba(255,255,255,.08)` and `.14` |
| Fonts | Big Shoulders Display 800/900, Noto Sans TC 400/500/700/900, Martian Mono 400/600 |
| Desktop shell | 48 px horizontal padding; 22 px header vertical padding; 620 px hero |
| Mobile shell | 18 px horizontal padding; 560 px hero; bottom tab safe-area padding |
| Typography | 76/46 px hero, 21 px section, 14 px card, 10-11 px mono metadata |
| Radii | 8 px posters, 10-14 px panels, full-pill actions/chips |
| Poster grids | 6 columns desktop, 3 columns at 390 px |
| Focus | 3 px amber outline, visible offset, no color-only active state |
| Icons | Existing Lucide Search, Home, Heart, User, Play, ChevronLeft/Right, Plus, X |

## Goals / Non-Goals

**Goals:**

- Apply the Marquee hierarchy and single accent consistently to the web shell and all requested surfaces.
- Render only values backed by current storage or APIs, with graceful absence and a reusable text cover when image data is unavailable.
- Keep every stacked layer independently buildable and reviewable.
- Preserve Edge/Cloudflare compatibility, Android contracts, reduced-motion behavior, and keyboard/remote focus visibility.

**Non-Goals:**

- Progressive source streaming, source latency/quality measurement, inferred recommendations, fabricated metadata, or a light theme.
- Android application UI changes, playback engine rewrites, API shape migrations, or new package dependencies.

## Decisions

### Implement prerequisite playback and search fixes before visual layers

The playback crash and irrelevant fallback rows obscure visual acceptance and empty-state verification. They are isolated in the first stack layer with regression tests. Alternative: hide failures in UI; rejected because it preserves broken behavior.

### Bind every Marquee element to real storage or API data

Play records power continue watching; favorites power the collection; Douban powers hot rails and its own ratings; search groups power counts and source badges; detail powers optional metadata. Unsupported mock labels are omitted. Alternative: seed demo content; rejected because it violates the no-fake-data requirement.

### Use a strict minimal title relevance predicate

A provider row is relevant when its normalized Simplified-Chinese, whitespace/punctuation-folded title contains the normalized query, or the query contains the title for a nontrivial title. Filtering occurs per provider after parsing, leaving API shape and concurrency unchanged. Alternative fuzzy ranking was rejected because it can silently remove legitimate titles and expands Phase 1.

### Keep search completion atomic and pagination client-side

The API continues to return after all configured providers settle. UI loading never claims a remaining source count. Aggregated groups are sliced into stable pages and reset to page one when query/filter changes. Alternative streaming search is deferred because it changes Edge transport and client state substantially.

### Use CSS variables and next font variables as the visual foundation

Tailwind names reference CSS variables for dark-only tokens. `next/font/google` provides self-hosted font files at build time; existing icon packages remain. Alternative runtime Google CSS adds a privacy/performance dependency and was rejected.

### Use a reusable text-typeset cover for missing or failed posters

The component derives a deterministic restrained surface variation from the title, displays the real title/year/type, and reports an accessible label. Image error changes to the fallback without layout shift. Alternative generic icons lose title identity and do not absorb poor source imagery as effectively.

### Preserve API, storage, and Android companion contracts

No route response fields, URL parameters, localStorage keys, or TV bridge messages change. `MoonTV-Android/` remains untouched. Shared web TV focus styling can adopt the amber token without changing focus navigation. Alternative cross-platform redesign in one change is too risky.

### Preserve player behavior and redesign only the outer composition

Artplayer/HLS lifecycle, resume storage, ad filtering, and source selection logic remain behaviorally unchanged. Player, episode, and source controls are rearranged around the existing callbacks. Alternative player rewrite would make visual and playback regressions inseparable.

### Enforce accessible focus and reduced motion across the shell

Interactive elements use semantic controls, amber focus-visible rings with offset, target sizes suitable for remote use, text labels beyond color, and `prefers-reduced-motion`. Alternative hover-only treatment fails keyboard and remote users.

## Implementation Contract

- Behavior: The web app renders Direction A's dark cinematic hierarchy on desktop 1280 and mobile 390. A play record produces a real continue hero and progress; no record produces no fake hero. Missing/failed posters render the text cover. Search defaults to aggregation, filters irrelevant fallback rows, exposes a real empty state, paginates aggregated groups, and labels sources without unmeasured performance claims. Detail/player shows only returned metadata and uses the existing source/episode callbacks. Login/loading/empty surfaces share tokens.
- Interface/data shape: Existing `/api/search`, `/api/detail`, `/api/douban`, favorites, playrecords, URL query parameters, `PlayRecord`, `Favorite`, and `SearchResult` shapes remain compatible. New pure relevance and pagination helpers accept typed inputs and return deterministic arrays/booleans. `TextCover` accepts title plus optional year/type/className and exposes an accessible image-equivalent label.
- Failure modes: Empty provider results remain non-cacheable. A failed poster becomes a text cover. Missing optional metadata leaves the row absent. A failed search shows a concise recoverable error/empty surface. Playback invalid or incomplete detail data produces a visible error rather than an SSR exception.
- Acceptance criteria: Each layer passes `pnpm test:ci` and `pnpm pages:build` with Node 22.23.5. Regression tests demonstrate the playback crash input and nonsense-query filtering. Component/helper tests cover text cover and pagination. Production-mode local screenshots at 1280 and 390 show before/after evidence. Draft PR bases form the requested seven-layer chain and no branch merges to main.
- Scope boundaries: Source streaming, network benchmarking, quality detection, schedules, editorial recommendations, Android app code, repo settings, preview deployment, and production deployment are out of scope.

## Risks / Trade-offs

- [Remote font build fetch can fail] → Use `next/font` only, retain system fallbacks, and verify the Cloudflare pages build on every layer.
- [Strict title filtering can reject aliases] → Normalize Traditional/Simplified text and punctuation, keep predicate deliberately explainable, and cover common title examples in tests.
- [Large player file is regression-prone] → Avoid lifecycle/control logic edits and keep its visual layer in a dedicated PR.
- [Stack depth makes review bases easy to misconfigure] → Create/push in order and verify each draft PR base with GitHub metadata.
- [External poster quality is inconsistent] → Handle both missing URL and image load failure with the same deterministic fallback.
- [Client pagination can move after aggregation/filtering] → Compute stable groups with memoization and reset page on dependency changes.
- [No Cloudflare previews] → Capture requested local production-mode screenshots and report the limitation.

## Migration Plan

1. Land only by merging the seven draft PRs bottom-up after Bruno's review; this task does not merge them.
2. Each layer can be reviewed/build-tested against its previous branch without data migration.
3. Roll back by closing/reverting the top affected layer; API/storage formats remain unchanged.

## Open Questions

None. Unsupported visual claims have explicit degradation rules and the requested stack order determines delivery.
