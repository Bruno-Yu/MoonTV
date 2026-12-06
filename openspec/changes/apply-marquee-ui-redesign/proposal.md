## Why

MoonTV's current interface gives every collection equal visual weight, mixes accent colors, repeats unaggregated search results, and exposes a playback SSR crash and irrelevant search results that prevent a trustworthy empty state. Direction A, "Marquee", fits the real product because MoonTV already has poster-led discovery, local play records, favorites, source names, episode counts, Douban hot lists, and a dark TV-oriented experience; it can be implemented without inventing catalog metadata or changing the Android companion app contract.

## What Changes

- Phase 0 verdict: proceed. The cinematic dark shell, amber focus/play accent, poster rails, continue-watching hero, favorites, ranked Douban rails, large search, aggregate results, source badges, pagination, player/source tabs, login treatment, skeletons, and empty states all map to current routes or persisted/API data.
- Map hero progress and "next" items to `PlayRecord` fields from `getAllPlayRecords`; omit the hero entirely when history is empty instead of fabricating a featured title.
- Map favorites and update-free labels to `Favorite` data from `getAllFavorites`; do not claim that a title has a new episode because no prior episode-count snapshot exists.
- Map hot/ranked rails to `/api/douban` title, poster, and rate values. Do not show a score on other content because search/detail data has no reliable rating.
- Map search type counts to returned `SearchResult.type_name`/`class`, aggregate by title/year/movie-vs-series, source badges to actual `source_name` groups, and pagination to client-side slices of the completed response.
- Degrade the mock's live "waiting for N sources" to a generic loading state because `/api/search` currently resolves all providers with `Promise.all`; streaming search is out of scope.
- Do not show "fastest", latency, quality, signal, or timeout badges because no source probe API exists. Source selection shows actual provider name and episode count only.
- Map detail/player metadata to real title, poster, year, class/type, description, source name, and episodes. Director, cast, area, and schedule rows render only if the detail response supplies them; schedules do not currently exist and are omitted.
- Fix the playback SSR TypeError and verify both development and production startup behavior with regression coverage.
- Reject unrelated provider fallback rows for nonsense queries with a minimal title relevance filter and regression coverage so the real empty state is reachable.
- Introduce Direction A tokens, `next/font` font variables, keyboard/remote focus rings, reduced-motion behavior, and Direction B's text-typeset cover fallback for missing or failed posters.
- Deliver seven stacked draft pull requests in dependency order: prerequisites; foundations; shell; home; search; detail/player; login/states. Every layer must pass `pnpm test:ci` and `pnpm pages:build` on Node 22.23.5.
- Keep Edge routes compatible with Cloudflare Pages: use Web APIs and pure helpers only, add no Node-only runtime imports, and add no heavy dependency.
- Keep `MoonTV-Android/`, TV bridge messages, URLs, query parameters, and API response shapes unchanged. The web `/tv` surface may inherit tokens/focus styling but its focus model remains intact.

## Non-Goals

- Streaming or per-provider progressive search, source benchmarking, inferred video quality, recommendation algorithms, update schedules, and fabricated editorial copy.
- Changes to playback/HLS/Artplayer behavior beyond the crash fix and outer layout.
- Changes to the Android companion application, repository settings, production deployment, protected main, or Cloudflare preview configuration.
- A light theme for Direction A or new UI/runtime dependency packages.

## Capabilities

### New Capabilities

- `marquee-interface`: The real-data-driven Direction A shell, home, search, player/detail, login and state presentation, including text-cover fallback and accessible interaction states.
- `playback-page-reliability`: Playback page SSR and production rendering remain safe when URL/search/detail data is incomplete.
- `search-result-relevance`: Search excludes provider fallback rows whose titles do not match the requested term while preserving legitimate title matches and a usable empty state.

### Modified Capabilities

(none)

## Impact

- Affected specs: marquee-interface, playback-page-reliability, search-result-relevance
- Affected code:
  - Modified: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/app/search/page.tsx`, `src/app/play/page.tsx`, `src/app/login/page.tsx`, `src/app/api/search/route.ts`, `src/lib/downstream.ts`, `src/lib/fetchVideoDetail.client.ts`, `src/lib/config.ts`, `src/components/PageLayout.tsx`, `src/components/Sidebar.tsx`, `src/components/MobileBottomNav.tsx`, `src/components/ContinueWatching.tsx`, `src/components/VideoCard.tsx`, `src/components/EpisodeSelector.tsx`, `src/components/tv/TVFocusableCard.tsx`, `tailwind.config.ts`
  - New: `src/components/TextCover.tsx`, `src/components/EmptyState.tsx`, `src/components/__tests__/TextCover.test.tsx`, `src/lib/__tests__/search-relevance.test.ts`
  - Removed: none
- APIs and storage: Existing public response shapes and localStorage/Redis/D1 keys remain compatible; filtering only removes demonstrably unrelated search rows.
- Dependencies and bundle: No package dependency is added; fonts use `next/font`, existing icon packages are reused, and client pagination is small pure state.
