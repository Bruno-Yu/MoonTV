## 1. Tests first

- [x] 1.1 `cast.test.ts`: SDK gating by browser, button visibility, load request, SDK loader.

## 2. Implementation

- [x] 2.1 `src/lib/cast.ts`, `src/components/CastButton.tsx`, button in the play page header.

## 3. Verification

- [x] 3.1 `pnpm test:ci`, `pnpm run pages:build`.
- [x] 3.2 Browser check (no device, stubbed device, iPhone user agent), muted, no real Cast device.
- [x] 3.3 CORS survey of the live sources.
- [ ] 3.4 Bruno: real TV test.
