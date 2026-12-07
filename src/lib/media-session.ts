/**
 * Media Session API helpers for the play page: lock-screen / notification
 * title, artwork and transport controls (play, pause, seek, previous / next
 * episode). Every call is feature-detected so unsupported browsers no-op.
 */

export interface NowPlayingInfo {
  title: string;
  /** 0-based */
  episodeIndex: number;
  totalEpisodes: number;
  poster?: string;
  sourceName?: string;
}

export interface MediaSessionControls {
  play: () => void;
  pause: () => void;
  /** Relative seek in seconds (negative = backwards). */
  seekBy: (seconds: number) => void;
  seekTo: (seconds: number) => void;
  previousEpisode: (() => void) | null;
  nextEpisode: (() => void) | null;
}

export const DEFAULT_SEEK_OFFSET = 10;

export function buildMetadataInit(info: NowPlayingInfo): MediaMetadataInit {
  const title =
    info.totalEpisodes > 1
      ? `${info.title} 第 ${info.episodeIndex + 1} 集`
      : info.title;
  const poster = toHttps(info.poster);
  return {
    title,
    artist: info.sourceName || 'MoonTV',
    album: 'MoonTV',
    artwork: poster ? [{ src: poster, sizes: '512x512' }] : [],
  };
}

/** Artwork over http is blocked on an https page; try the https URL. */
function toHttps(url?: string): string {
  const u = (url || '').trim();
  if (u.startsWith('https://')) return u;
  if (u.startsWith('http://')) return 'https://' + u.slice('http://'.length);
  return '';
}

type Action =
  | 'play'
  | 'pause'
  | 'seekbackward'
  | 'seekforward'
  | 'seekto'
  | 'previoustrack'
  | 'nexttrack';

const ACTIONS: Action[] = [
  'play',
  'pause',
  'seekbackward',
  'seekforward',
  'seekto',
  'previoustrack',
  'nexttrack',
];

function setHandler(
  ms: MediaSession,
  action: Action,
  handler: MediaSessionActionHandler | null
) {
  try {
    ms.setActionHandler(action, handler);
  } catch {
    // The browser does not support this action.
  }
}

/**
 * Publish metadata and handlers. A null previous/next handler hides that
 * button on the lock screen. Returns a cleanup that clears everything.
 */
export function bindMediaSession(
  ms: MediaSession | undefined,
  info: NowPlayingInfo,
  controls: MediaSessionControls,
  MetadataCtor: typeof MediaMetadata | undefined = typeof MediaMetadata !==
  'undefined'
    ? MediaMetadata
    : undefined
): () => void {
  if (!ms) return () => undefined;

  if (MetadataCtor) {
    try {
      ms.metadata = new MetadataCtor(buildMetadataInit(info));
    } catch {
      // ignore: metadata is cosmetic
    }
  }

  setHandler(ms, 'play', () => controls.play());
  setHandler(ms, 'pause', () => controls.pause());
  setHandler(ms, 'seekbackward', (d) =>
    controls.seekBy(-(d.seekOffset || DEFAULT_SEEK_OFFSET))
  );
  setHandler(ms, 'seekforward', (d) =>
    controls.seekBy(d.seekOffset || DEFAULT_SEEK_OFFSET)
  );
  setHandler(ms, 'seekto', (d) => {
    if (typeof d.seekTime === 'number') controls.seekTo(d.seekTime);
  });
  const prev = controls.previousEpisode;
  const next = controls.nextEpisode;
  setHandler(ms, 'previoustrack', prev ? () => prev() : null);
  setHandler(ms, 'nexttrack', next ? () => next() : null);

  return () => {
    ACTIONS.forEach((a) => setHandler(ms, a, null));
    try {
      ms.metadata = null;
    } catch {
      // ignore
    }
  };
}

/** Keep the lock-screen scrubber in sync. Ignores invalid values. */
export function updatePositionState(
  ms: MediaSession | undefined,
  state: { duration: number; position: number; playbackRate: number }
) {
  if (!ms || typeof ms.setPositionState !== 'function') return;
  const { duration, position, playbackRate } = state;
  if (!Number.isFinite(duration) || duration <= 0) return;
  if (!Number.isFinite(position) || position < 0) return;
  try {
    ms.setPositionState({
      duration,
      position: Math.min(position, duration),
      playbackRate: playbackRate > 0 ? playbackRate : 1,
    });
  } catch {
    // ignore
  }
}

/** True when the browser can show this video in picture-in-picture. */
export function isPictureInPictureSupported(
  doc: Document | undefined,
  video?: HTMLVideoElement | null
): boolean {
  if (!doc) return false;
  if (
    (doc as Document & { pictureInPictureEnabled?: boolean })
      .pictureInPictureEnabled
  ) {
    return !video?.disablePictureInPicture;
  }
  const v = video as
    | (HTMLVideoElement & {
        webkitSupportsPresentationMode?: (mode: string) => boolean;
      })
    | null
    | undefined;
  return (
    typeof v?.webkitSupportsPresentationMode === 'function' &&
    v.webkitSupportsPresentationMode('picture-in-picture')
  );
}
