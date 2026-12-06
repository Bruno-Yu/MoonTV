## 1. Layer 1 - Prerequisite reliability

- [x] 1.1 Implement prerequisite playback and search fixes before visual layers: satisfy "Playback server rendering is null-safe", "Invalid playback input fails visibly", "Provider rows match the requested title", and "Empty aggregate is not cached" with regression tests reproducing the SSR TypeError and nonsense-query fallback; verify development and production play requests plus `pnpm test:ci` and `pnpm pages:build`.
- [x] 1.2 Use a strict minimal title relevance predicate that preserves Traditional/Simplified, punctuation, and case matches without fuzzy scoring; verify the concrete spec examples in focused Jest tests.

## 2. Layer 2 - Visual foundation

- [x] 2.1 Use CSS variables and next font variables as the visual foundation, add Direction A Tailwind tokens, preserve reduced motion, and set the default site name to MoonTV; verify computed classes/content in tests plus `pnpm test:ci` and `pnpm pages:build`.
- [x] 2.2 Use a reusable text-typeset cover for missing or failed posters and satisfy "Missing posters use a text cover" for both absent URLs and image errors; verify `TextCover` and card fallback component tests.

## 3. Layer 3 - Application shell

- [x] 3.1 Enforce accessible focus and reduced motion across the shell while applying the desktop header and four-item mobile tab bar; satisfy "Accessible dark shell" and "Existing platform contracts remain stable" with keyboard-accessible names, amber focus-visible styling, unchanged URLs/TV bridge/Android tree, focused tests, `pnpm test:ci`, and `pnpm pages:build`.

## 4. Layer 4 - Home

- [x] 4.1 Bind every Marquee element to real storage or API data on the home surface: a real play record drives the hero/progress, favorites and Douban drive rails/ratings, and absent data produces no invented content; satisfy "Real data drives visual content" with component/helper tests, `pnpm test:ci`, and `pnpm pages:build`.

## 5. Layer 5 - Search

- [x] 5.1 Keep search completion atomic and pagination client-side: default to aggregation, show real type/source counts, paginate deterministic grouped results, reset page after search state changes, and avoid live-source/fastest claims; satisfy "Search results paginate predictably" with the twelve-group page example test, `pnpm test:ci`, and `pnpm pages:build`.

## 6. Layer 6 - Detail and player

- [x] 6.1 Preserve player behavior and redesign only the outer composition: arrange the existing player, episode/source panel, and real optional detail metadata without changing Artplayer/HLS/resume/source callbacks; verify regression tests, `pnpm test:ci`, and `pnpm pages:build`.

## 7. Layer 7 - Login and states

- [x] 7.1 Apply the Marquee login, loading, error, search-empty, and favorites-empty surfaces with truthful copy and accessible recovery actions; verify component/page tests, `pnpm test:ci`, and `pnpm pages:build`.

## 8. Delivery evidence

- [ ] 8.1 Preserve API, storage, and Android companion contracts across all seven stacked draft PRs, verify each PR base and CI status through GitHub metadata, and confirm `MoonTV-Android/` has no diff.
- [ ] 8.2 Capture production-mode before/after screenshots at 1280 and 390 using only a throwaway shell PASSWORD and localStorage, then produce and validate schema version 1.0 `report.json` containing the Phase 0 verdict, ordered PR links, CI, dropped elements, and production risks.
