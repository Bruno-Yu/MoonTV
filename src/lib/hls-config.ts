/**
 * hls.js buffer settings for on-demand video over mobile networks.
 *
 * Previous values (before 2026-12): lowLatencyMode true, maxBufferLength 30,
 * backBufferLength 30, maxBufferSize 60 MB, maxMaxBufferLength left at the
 * hls.js default of 600 s.
 *
 * Measured 2026-12-07 (headless Chrome, a ruyi source at ~1–2 Mbps, 30 s of
 * playback, then the network cut for 45 s): the old settings had 454–496 s
 * buffered ahead before the cut, because hls.js grows the buffer towards
 * maxMaxBufferLength while it stays under maxBufferSize. On a phone that is up
 * to 8 minutes of video (≈ 60 MB) downloaded and thrown away when the viewer
 * stops watching. The new settings had 122 s buffered ahead. Both rode out the
 * 45 s cut with zero stalls; time to first frame was 1.6–1.9 s for both.
 *
 * - lowLatencyMode false: it is meant for LL-HLS live streams; every source
 *   here is on-demand.
 * - maxBufferLength 60 s: the buffer hls.js always tries to keep, enough to
 *   ride out a lift, a tunnel or a cell handover.
 * - maxMaxBufferLength 120 s: the most it grows to on a fast connection, which
 *   caps wasted data at about two minutes of video.
 * - maxBufferSize 60 MB: memory cap for high-bitrate sources (iOS Safari evicts
 *   media buffers above roughly 100 MB).
 * - backBufferLength 20 s: enough for the 10 s rewind shortcut while giving
 *   memory back sooner on phones.
 * - startFragPrefetch true: fetch the next fragment while the first one is
 *   still being parsed.
 */
export const HLS_PLAYBACK_CONFIG = {
  lowLatencyMode: false,
  maxBufferLength: 60,
  maxMaxBufferLength: 120,
  maxBufferSize: 60 * 1000 * 1000,
  backBufferLength: 20,
  startFragPrefetch: true,
} as const;
