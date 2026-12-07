/**
 * Warm the start of the next episode near the end of the current one.
 *
 * Only the playlist(s) and the first few segments are fetched, never the whole
 * episode. The responses land in the browser's HTTP cache, so hls.js gets them
 * from there when the next episode starts (when the CDN marks them cacheable,
 * which the common sources do). Failures are ignored: preloading is a hint.
 */

/** Start preloading when this many seconds are left. */
export const PRELOAD_LEAD_SECONDS = 60;
/** How many media segments to fetch (≈ 10–30 s of video for 4–10 s segments). */
export const PRELOAD_SEGMENT_COUNT = 3;
/** Skip a segment that claims to be larger than this (a mislabelled file). */
export const PRELOAD_MAX_SEGMENT_BYTES = 20 * 1024 * 1024;

export interface PreloadTriggerInput {
  currentTime: number;
  duration: number;
  hasNextEpisode: boolean;
  alreadyPreloaded: boolean;
  /** navigator.connection.saveData */
  saveData?: boolean;
}

export function shouldPreloadNextEpisode(i: PreloadTriggerInput): boolean {
  if (!i.hasNextEpisode || i.alreadyPreloaded || i.saveData) return false;
  if (!Number.isFinite(i.duration) || i.duration <= 0) return false;
  if (!Number.isFinite(i.currentTime) || i.currentTime <= 0) return false;
  const remaining = i.duration - i.currentTime;
  return remaining > 0 && remaining <= PRELOAD_LEAD_SECONDS;
}

export type ParsedPlaylist =
  | { kind: 'master'; variants: string[] }
  | {
      kind: 'media';
      segments: string[];
      initSegment: string | null;
      /** EXT-X-BYTERANGE: segments are ranges of one big file. */
      byteRange: boolean;
    };

function resolve(uri: string, base: string): string | null {
  try {
    return new URL(uri, base).toString();
  } catch {
    return null;
  }
}

export function parsePlaylist(text: string, baseUrl: string): ParsedPlaylist {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
    const variants: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
      const uri = lines.slice(i + 1).find((l) => !l.startsWith('#'));
      const abs = uri && resolve(uri, baseUrl);
      if (abs) variants.push(abs);
    }
    return { kind: 'master', variants };
  }

  let initSegment: string | null = null;
  let byteRange = false;
  const segments: string[] = [];
  for (const line of lines) {
    if (line.startsWith('#EXT-X-BYTERANGE')) byteRange = true;
    if (line.startsWith('#EXT-X-MAP')) {
      if (/BYTERANGE=/i.test(line)) byteRange = true;
      const m = line.match(/URI="([^"]+)"/i);
      if (m) initSegment = resolve(m[1], baseUrl);
      continue;
    }
    if (line.startsWith('#')) continue;
    const abs = resolve(line, baseUrl);
    if (abs) segments.push(abs);
  }
  return { kind: 'media', segments, initSegment, byteRange };
}

export interface PreloadResult {
  playlists: string[];
  segments: string[];
}

export interface PreloadOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  segmentCount?: number;
  maxSegmentBytes?: number;
}

/**
 * Fetch the episode's playlist (master → first variant) and its first
 * segments, one at a time so the current episode keeps most of the bandwidth.
 */
export async function preloadEpisodeStart(
  url: string,
  opts: PreloadOptions = {}
): Promise<PreloadResult> {
  const doFetch = opts.fetchImpl || fetch;
  const count = opts.segmentCount ?? PRELOAD_SEGMENT_COUNT;
  const maxBytes = opts.maxSegmentBytes ?? PRELOAD_MAX_SEGMENT_BYTES;
  const init: RequestInit = {
    mode: 'cors',
    credentials: 'omit',
    signal: opts.signal,
  };
  const result: PreloadResult = { playlists: [], segments: [] };

  try {
    let playlistUrl = url;
    let parsed: ParsedPlaylist | null = null;
    // At most two hops: master playlist → media playlist.
    for (let hop = 0; hop < 2; hop++) {
      const res = await doFetch(playlistUrl, init);
      if (!res.ok) return result;
      const text = await res.text();
      result.playlists.push(playlistUrl);
      parsed = parsePlaylist(text, res.url || playlistUrl);
      if (parsed.kind === 'media') break;
      if (!parsed.variants.length) return result;
      playlistUrl = parsed.variants[0];
    }
    if (!parsed || parsed.kind !== 'media' || parsed.byteRange) return result;

    const targets = [
      ...(parsed.initSegment ? [parsed.initSegment] : []),
      ...parsed.segments.slice(0, count),
    ];
    for (const seg of targets) {
      if (opts.signal?.aborted) break;
      const res = await doFetch(seg, init);
      const len = Number(res.headers.get('content-length') || 0);
      if (!res.ok || len > maxBytes) {
        await res.body?.cancel().catch(() => undefined);
        continue;
      }
      // Read the body so the response is stored in the HTTP cache.
      await res.arrayBuffer();
      result.segments.push(seg);
    }
  } catch {
    // Aborted or network error: preloading is best-effort.
  }
  return result;
}
