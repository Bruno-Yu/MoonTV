/**
 * Hand playback from the web player to the native (Media3/ExoPlayer) player
 * inside the MoonTV Android TV app, and receive progress back from it.
 *
 * The Android app exposes `window.AndroidTV.playNative(json)`. Only the TV app
 * build that ships the native player defines that method, so its presence is
 * the feature check: browsers and older APKs keep using the web player.
 *
 * Progress flows back through `window.__moontvNativeProgress(json)`, which the
 * app calls about every 10 seconds and when the player closes. The web side
 * then stores it with the normal play-record logic (`savePlayRecord`), so the
 * history page and resume keep working without any new server endpoint.
 */

import type { PlayRecord } from './db.client';

/** Name of the global callback the Android app calls with progress JSON. */
export const NATIVE_PROGRESS_CALLBACK = '__moontvNativeProgress';

/** Payload sent to the native player. Never add cookies or tokens here. */
export interface NativePlayPayload {
  version: 1;
  source: string;
  id: string;
  title: string;
  sourceName: string;
  year: string;
  poster: string;
  /** 0-based index of the episode to start. */
  episodeIndex: number;
  /** Absolute http(s) URLs; '' keeps the index of an unusable episode. */
  episodes: string[];
  /** Where to start the first episode, in seconds. */
  resumeSeconds: number;
}

export type NativeProgressReason =
  | 'tick'
  | 'pause'
  | 'episode'
  | 'ended'
  | 'exit'
  | 'error';

export interface NativeProgress {
  source: string;
  id: string;
  /** 0-based episode index the native player is on. */
  episodeIndex: number;
  positionSeconds: number;
  durationSeconds: number;
  reason: NativeProgressReason;
  error?: string;
}

/** What the play page currently shows; progress for anything else is stale. */
export interface NativePlaybackContext {
  source: string;
  id: string;
  title: string;
  sourceName: string;
  year: string;
  cover: string;
  totalEpisodes: number;
}

export type NativeWindow = Window & {
  AndroidTV?: { playNative?: (json: string) => unknown };
  [NATIVE_PROGRESS_CALLBACK]?: (raw: unknown) => void;
};

const REASONS: NativeProgressReason[] = [
  'tick',
  'pause',
  'episode',
  'ended',
  'exit',
  'error',
];

function currentWindow(): NativeWindow | null {
  return typeof window === 'undefined' ? null : (window as NativeWindow);
}

/** True only inside the TV app build that ships the native player. */
export function canPlayNative(win: NativeWindow | null = currentWindow()) {
  return typeof win?.AndroidTV?.playNative === 'function';
}

/** Resolve a stream URL to an absolute http(s) URL, or null if unusable. */
export function toAbsoluteMediaUrl(url: string, base: string): string | null {
  if (!url || !url.trim()) return null;
  try {
    const resolved = new URL(url.trim(), base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export interface BuildNativePayloadInput {
  source: string;
  id: string;
  title: string;
  sourceName: string;
  year: string;
  poster: string;
  episodes: string[];
  episodeIndex: number;
  resumeSeconds: number | null | undefined;
  /** Base for relative URLs, normally `window.location.href`. */
  base: string;
}

/**
 * Build the playNative payload from the play page's state. Returns null when
 * the selected episode has no playable URL, so the caller can show an error
 * (or fall back to the web player) instead of opening an empty native player.
 */
export function buildNativePlayPayload(
  input: BuildNativePayloadInput
): NativePlayPayload | null {
  const { episodes, episodeIndex } = input;
  if (!input.source || !input.id) return null;
  if (!Array.isArray(episodes) || episodes.length === 0) return null;
  if (
    !Number.isInteger(episodeIndex) ||
    episodeIndex < 0 ||
    episodeIndex >= episodes.length
  ) {
    return null;
  }

  const absolute = episodes.map(
    (url) => toAbsoluteMediaUrl(url, input.base) ?? ''
  );
  if (!absolute[episodeIndex]) return null;

  const resume = Number(input.resumeSeconds);
  return {
    version: 1,
    source: input.source,
    id: input.id,
    title: input.title,
    sourceName: input.sourceName,
    year: input.year,
    poster: toAbsoluteMediaUrl(input.poster, input.base) ?? '',
    episodeIndex,
    episodes: absolute,
    resumeSeconds:
      Number.isFinite(resume) && resume > 0 ? Math.floor(resume) : 0,
  };
}

/**
 * Ask the Android app to play. Returns false when there is no native player
 * or the app refused the payload; the caller then keeps the web player.
 */
export function startNativePlayback(
  payload: NativePlayPayload,
  win: NativeWindow | null = currentWindow()
): boolean {
  const playNative = win?.AndroidTV?.playNative;
  if (typeof playNative !== 'function') return false;
  try {
    // Called as a method: the WebView bridge needs its `this`.
    const result = win?.AndroidTV?.playNative?.(JSON.stringify(payload));
    return result !== false;
  } catch {
    return false;
  }
}

function nonNegativeNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Validate progress from the app; accepts a JSON string or an object. */
export function parseNativeProgress(raw: unknown): NativeProgress | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;

  const episodeIndex = nonNegativeNumber(obj.episodeIndex);
  const positionSeconds = nonNegativeNumber(obj.positionSeconds);
  const durationSeconds = nonNegativeNumber(obj.durationSeconds);
  const reason = obj.reason as NativeProgressReason;
  if (
    typeof obj.source !== 'string' ||
    typeof obj.id !== 'string' ||
    !obj.source ||
    !obj.id ||
    episodeIndex === null ||
    !Number.isInteger(episodeIndex) ||
    positionSeconds === null ||
    durationSeconds === null ||
    !REASONS.includes(reason)
  ) {
    return null;
  }

  const progress: NativeProgress = {
    source: obj.source,
    id: obj.id,
    episodeIndex,
    positionSeconds,
    durationSeconds,
    reason,
  };
  if (typeof obj.error === 'string' && obj.error) {
    progress.error = obj.error.slice(0, 300);
  }
  return progress;
}

/**
 * Turn native progress into a play record, using the same rule as the web
 * player: nothing is stored before 1 second or without a known duration.
 */
export function nativeProgressToPlayRecord(
  progress: NativeProgress,
  ctx: NativePlaybackContext,
  now: number = Date.now()
): PlayRecord | null {
  if (progress.positionSeconds < 1 || progress.durationSeconds <= 0) {
    return null;
  }
  if (!ctx.title) return null;
  return {
    title: ctx.title,
    source_name: ctx.sourceName,
    year: ctx.year,
    cover: ctx.cover,
    index: progress.episodeIndex + 1, // play records use 1-based episodes
    total_episodes: ctx.totalEpisodes || 1,
    play_time: Math.floor(progress.positionSeconds),
    total_time: Math.floor(progress.durationSeconds),
    save_time: now,
  };
}

/** True when progress belongs to what the page currently shows. */
export function isProgressForContext(
  progress: NativeProgress,
  ctx: NativePlaybackContext
): boolean {
  return (
    progress.source === ctx.source &&
    progress.id === ctx.id &&
    (ctx.totalEpisodes <= 0 || progress.episodeIndex < ctx.totalEpisodes)
  );
}

/**
 * Store native progress with the existing play-record writer. Progress for a
 * different title or source (for example after 換源) is ignored.
 */
export async function persistNativeProgress(
  progress: NativeProgress,
  ctx: NativePlaybackContext,
  save: (source: string, id: string, record: PlayRecord) => Promise<void>,
  now: number = Date.now()
): Promise<PlayRecord | null> {
  if (!isProgressForContext(progress, ctx)) return null;
  const record = nativeProgressToPlayRecord(progress, ctx, now);
  if (!record) return null;
  await save(ctx.source, ctx.id, record);
  return record;
}

/**
 * Install the global callback the app calls with progress. Invalid payloads
 * are dropped. Returns a cleanup that removes the callback it installed.
 */
export function registerNativeProgressHandler(
  handler: (progress: NativeProgress) => void,
  win: NativeWindow | null = currentWindow()
): () => void {
  if (!win) return () => undefined;
  const callback = (raw: unknown) => {
    const progress = parseNativeProgress(raw);
    if (progress) handler(progress);
  };
  win[NATIVE_PROGRESS_CALLBACK] = callback;
  return () => {
    if (win[NATIVE_PROGRESS_CALLBACK] === callback) {
      delete win[NATIVE_PROGRESS_CALLBACK];
    }
  };
}
