/**
 * Google Cast (Chromecast / Google TV) sender helpers for the play page.
 *
 * Uses the Web Sender SDK with the Default Media Receiver, so no receiver app
 * has to be registered. The TV fetches the HLS URL itself, so the source's
 * playlist and segments must allow cross-origin requests (CORS).
 *
 * The SDK only works in Chromium browsers on Android and desktop. On iOS every
 * browser is WebKit without Cast; there the player's AirPlay button is the
 * native equivalent, so the SDK is not even downloaded.
 */

export const CAST_SDK_URL =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

/** Default Media Receiver app id (chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID). */
export const DEFAULT_RECEIVER_APP_ID = 'CC1AD845';

export function isIOSLike(ua: string, maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports itself as a Mac with a touch screen.
  return /Macintosh/i.test(ua) && maxTouchPoints > 1;
}

/** True only where the Cast sender SDK can work: Chromium, not iOS, not a WebView. */
export function canUseCastSdk(ua: string, maxTouchPoints = 0): boolean {
  if (isIOSLike(ua, maxTouchPoints)) return false;
  if (!/Chrome\/\d+/.test(ua)) return false; // Firefox, Safari
  if (/; wv\)/.test(ua)) return false; // Android WebView (the Android TV app)
  return true;
}

/** Cast states from cast.framework.CastState. */
export type CastState =
  | 'NO_DEVICES_AVAILABLE'
  | 'NOT_CONNECTED'
  | 'CONNECTING'
  | 'CONNECTED';

/** Show the button only when at least one Cast device was found. */
export function isCastButtonVisible(state: string | null | undefined): boolean {
  return (
    state === 'NOT_CONNECTED' || state === 'CONNECTING' || state === 'CONNECTED'
  );
}

export interface CastMediaInput {
  url: string;
  title: string;
  /** e.g. "第 3 集" */
  subtitle?: string;
  poster?: string;
  /** Resume position in seconds. */
  currentTime?: number;
}

export interface CastMediaDescriptor {
  contentId: string;
  contentType: string;
  /** Only for HLS: the receiver must be told the segment container. */
  hls: boolean;
  title: string;
  subtitle: string;
  images: string[];
  currentTime: number;
}

function toHttps(url?: string): string {
  const u = (url || '').trim();
  if (u.startsWith('https://')) return u;
  if (u.startsWith('http://')) return 'https://' + u.slice('http://'.length);
  return '';
}

export function contentTypeFor(url: string): string {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // keep the raw string
  }
  if (/\.mp4$/i.test(path)) return 'video/mp4';
  if (/\.webm$/i.test(path)) return 'video/webm';
  // Every source here serves HLS, usually with an .m3u8 path.
  return 'application/x-mpegurl';
}

/** Plain description of what to send; converted to SDK objects by toLoadRequest. */
export function buildCastMedia(input: CastMediaInput): CastMediaDescriptor {
  const contentType = contentTypeFor(input.url);
  const poster = toHttps(input.poster);
  const t = input.currentTime;
  return {
    contentId: input.url,
    contentType,
    hls: contentType === 'application/x-mpegurl',
    title: input.title,
    subtitle: input.subtitle || '',
    images: poster ? [poster] : [],
    currentTime:
      typeof t === 'number' && Number.isFinite(t) && t > 0 ? Math.floor(t) : 0,
  };
}

/* ------------------------------------------------------------------------ */
/* SDK glue. Kept small and typed loosely: the SDK has no bundled types.     */
/* ------------------------------------------------------------------------ */

/* eslint-disable @typescript-eslint/no-explicit-any */
type CastWindow = Window & {
  __onGCastApiAvailable?: (available: boolean) => void;
  cast?: any;
  chrome?: any;
};

let sdkPromise: Promise<boolean> | null = null;

/** Load the sender SDK once. Resolves false when Cast cannot be used. */
export function loadCastSdk(
  win: CastWindow = window as CastWindow,
  doc: Document = document,
  timeoutMs = 10000
): Promise<boolean> {
  if (sdkPromise) return sdkPromise;
  if (!canUseCastSdk(win.navigator.userAgent, win.navigator.maxTouchPoints)) {
    return Promise.resolve(false);
  }
  sdkPromise = new Promise<boolean>((resolve) => {
    if (win.cast?.framework && win.chrome?.cast) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), timeoutMs);
    win.__onGCastApiAvailable = (available) => {
      clearTimeout(timer);
      resolve(Boolean(available && win.cast?.framework));
    };
    const s = doc.createElement('script');
    s.src = CAST_SDK_URL;
    s.async = true;
    s.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    doc.head.appendChild(s);
  }).then((ok) => {
    if (!ok) sdkPromise = null; // allow a retry on the next page
    return ok;
  });
  return sdkPromise;
}

/** For tests. */
export function resetCastSdkForTests() {
  sdkPromise = null;
}

export function initCastContext(win: CastWindow): any {
  const ctx = win.cast.framework.CastContext.getInstance();
  ctx.setOptions({
    receiverApplicationId:
      win.chrome?.cast?.media?.DEFAULT_MEDIA_RECEIVER_APP_ID ||
      DEFAULT_RECEIVER_APP_ID,
    autoJoinPolicy: win.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
  });
  return ctx;
}

export function toLoadRequest(win: CastWindow, d: CastMediaDescriptor): any {
  const media = win.chrome.cast.media;
  const info = new media.MediaInfo(d.contentId, d.contentType);
  info.streamType = media.StreamType.BUFFERED;
  if (d.hls) {
    if (media.HlsSegmentFormat)
      info.hlsSegmentFormat = media.HlsSegmentFormat.TS;
    if (media.HlsVideoSegmentFormat) {
      info.hlsVideoSegmentFormat = media.HlsVideoSegmentFormat.MPEG2_TS;
    }
  }
  const meta = new media.GenericMediaMetadata();
  meta.title = d.title;
  meta.subtitle = d.subtitle;
  meta.images = d.images.map((url) => new win.chrome.cast.Image(url));
  info.metadata = meta;

  const req = new media.LoadRequest(info);
  req.autoplay = true;
  req.currentTime = d.currentTime;
  return req;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
