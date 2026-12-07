## Problem

Watching on the TV means opening the Android TV app or mirroring the whole phone screen. Phase 2 of the TV and mobile plan (Orca item 29) is a proof of concept: hand the current episode from the phone to a Chromecast / Google TV.

## Proposed Solution

- `src/lib/cast.ts` + `src/components/CastButton.tsx`: Google Cast Web Sender SDK with the Default Media Receiver (`CC1AD845`, no paid receiver registration). On click it sends the current episode's HLS URL, the title, the episode label, the poster and the current position, then pauses local playback.
- The SDK is downloaded only in Chromium browsers on Android and desktop. It is skipped on iOS/iPadOS (every browser there is WebKit without Cast; the player's existing AirPlay button and the `<source>` fallback cover AirPlay), Safari, Firefox and the Android TV WebView.
- The button renders only when the SDK reports a device (`NOT_CONNECTED`, `CONNECTING`, `CONNECTED`).

## Non-Goals

- No custom receiver, no queue/next-episode on the TV, no remote control UI beyond the Cast system dialog.
- No ad filtering on the TV: the receiver loads the original playlist.
- No proxy for sources without CORS.

## Success Criteria

- Jest pins where the SDK loads, when the button shows, and the exact load request (URL, content type, HLS segment format, metadata, resume position).
- In Chrome on a local production build: with no Cast device the button stays hidden and nothing breaks; with a device reported it shows, and clicking sends the expected request and pauses local playback; with an iPhone user agent the SDK is never requested.
- Bruno casts to a real TV (steps in the report).
