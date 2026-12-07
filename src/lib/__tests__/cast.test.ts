// Casting hands the TV a URL it fetches by itself. What we send must resume
// where the viewer is, and the SDK must only load where Cast can work, so iOS
// Safari (AirPlay instead) and the Android TV WebView never pay for it.
import {
  buildCastMedia,
  CAST_SDK_URL,
  canUseCastSdk,
  contentTypeFor,
  DEFAULT_RECEIVER_APP_ID,
  initCastContext,
  isCastButtonVisible,
  isIOSLike,
  loadCastSdk,
  resetCastSdkForTests,
  toLoadRequest,
} from '@/lib/cast';

const UA = {
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  ipadOs:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  firefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36',
};

describe('where the Cast SDK is loaded', () => {
  it.each([
    ['Chrome on Android', UA.chromeAndroid],
    ['Chrome on macOS', UA.chromeMac],
    ['Edge on Windows', UA.edgeWin],
  ])('loads on %s', (_n, ua) => {
    expect(canUseCastSdk(ua)).toBe(true);
  });

  it.each([
    ['iPhone Safari (AirPlay instead)', UA.safariIphone, 5],
    ['Chrome on iPhone (WebKit, no Cast)', UA.chromeIphone, 5],
    ['iPadOS desktop-mode Safari', UA.ipadOs, 5],
    ['Safari on macOS', UA.safariMac, 0],
    ['Firefox', UA.firefox, 0],
    ['the Android TV app WebView', UA.androidWebView, 0],
  ])('is skipped on %s', (_n, ua, touch) => {
    expect(canUseCastSdk(ua, touch)).toBe(false);
  });

  it('tells iPadOS from a real Mac by touch support', () => {
    expect(isIOSLike(UA.ipadOs, 5)).toBe(true);
    expect(isIOSLike(UA.ipadOs, 0)).toBe(false);
  });
});

describe('isCastButtonVisible', () => {
  it('shows the button once a device is found', () => {
    for (const s of ['NOT_CONNECTED', 'CONNECTING', 'CONNECTED']) {
      expect(isCastButtonVisible(s)).toBe(true);
    }
  });
  it('hides it with no devices or before the SDK is ready', () => {
    for (const s of ['NO_DEVICES_AVAILABLE', null, undefined, '']) {
      expect(isCastButtonVisible(s)).toBe(false);
    }
  });
});

describe('buildCastMedia', () => {
  it('sends the HLS URL, title, poster and resume position', () => {
    expect(
      buildCastMedia({
        url: 'https://cdn.example/ep3/index.m3u8',
        title: '繁花',
        subtitle: '第 3 集',
        poster: 'http://img.example/p.jpg',
        currentTime: 754.8,
      })
    ).toEqual({
      contentId: 'https://cdn.example/ep3/index.m3u8',
      contentType: 'application/x-mpegurl',
      hls: true,
      title: '繁花',
      subtitle: '第 3 集',
      images: ['https://img.example/p.jpg'],
      currentTime: 754,
    });
  });

  it('starts from 0 for an invalid position and drops unusable posters', () => {
    for (const currentTime of [undefined, NaN, -5, Infinity]) {
      const m = buildCastMedia({
        url: 'https://c.example/a.m3u8',
        title: 'x',
        currentTime,
        poster: '',
      });
      expect(m.currentTime).toBe(0);
      expect(m.images).toEqual([]);
      expect(m.subtitle).toBe('');
    }
  });

  it('labels MP4 sources so the receiver does not treat them as HLS', () => {
    expect(contentTypeFor('https://c.example/movie.mp4?sign=1')).toBe(
      'video/mp4'
    );
    expect(contentTypeFor('https://c.example/movie.webm')).toBe('video/webm');
    expect(contentTypeFor('https://c.example/play/index.m3u8')).toBe(
      'application/x-mpegurl'
    );
    expect(contentTypeFor('not a url')).toBe('application/x-mpegurl');
    expect(
      buildCastMedia({ url: 'https://c.example/m.mp4', title: 'x' }).hls
    ).toBe(false);
  });
});

/* A minimal stand-in for the Cast SDK objects. */
function fakeCastWindow() {
  class MediaInfo {
    [k: string]: unknown;
    constructor(public contentId: string, public contentType: string) {}
  }
  class GenericMediaMetadata {
    [k: string]: unknown;
  }
  class LoadRequest {
    [k: string]: unknown;
    constructor(public media: MediaInfo) {}
  }
  class Image {
    constructor(public url: string) {}
  }
  const setOptions = jest.fn();
  const win = {
    chrome: {
      cast: {
        AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
        Image,
        media: {
          DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
          MediaInfo,
          GenericMediaMetadata,
          LoadRequest,
          StreamType: { BUFFERED: 'BUFFERED' },
          HlsSegmentFormat: { TS: 'ts' },
          HlsVideoSegmentFormat: { MPEG2_TS: 'mpeg2_ts' },
        },
      },
    },
    cast: {
      framework: { CastContext: { getInstance: () => ({ setOptions }) } },
    },
  };
  return { win: win as unknown as Window, setOptions };
}

describe('SDK glue', () => {
  it('uses the free Default Media Receiver', () => {
    const { win, setOptions } = fakeCastWindow();
    initCastContext(win);
    expect(setOptions).toHaveBeenCalledWith({
      receiverApplicationId: DEFAULT_RECEIVER_APP_ID,
      autoJoinPolicy: 'origin_scoped',
    });
  });

  it('builds a load request that autoplays at the resume position', () => {
    const { win } = fakeCastWindow();
    const req = toLoadRequest(
      win,
      buildCastMedia({
        url: 'https://cdn.example/ep3/index.m3u8',
        title: '繁花',
        subtitle: '第 3 集',
        poster: 'https://img.example/p.jpg',
        currentTime: 120,
      })
    );
    expect(req.autoplay).toBe(true);
    expect(req.currentTime).toBe(120);
    expect(req.media).toMatchObject({
      contentId: 'https://cdn.example/ep3/index.m3u8',
      contentType: 'application/x-mpegurl',
      streamType: 'BUFFERED',
      hlsSegmentFormat: 'ts',
      hlsVideoSegmentFormat: 'mpeg2_ts',
    });
    expect(req.media.metadata).toMatchObject({
      title: '繁花',
      subtitle: '第 3 集',
    });
    expect(req.media.metadata.images[0].url).toBe('https://img.example/p.jpg');
  });

  it('leaves the HLS segment format unset for MP4', () => {
    const { win } = fakeCastWindow();
    const req = toLoadRequest(
      win,
      buildCastMedia({ url: 'https://c.example/m.mp4', title: 'x' })
    );
    expect(req.media.hlsSegmentFormat).toBeUndefined();
  });
});

describe('loadCastSdk', () => {
  const makeWin = (ua: string) =>
    ({
      navigator: { userAgent: ua, maxTouchPoints: 0 },
    } as unknown as Window & {
      __onGCastApiAvailable?: (ok: boolean) => void;
      cast?: unknown;
      chrome?: unknown;
    });

  beforeEach(() => {
    resetCastSdkForTests();
    document.head.innerHTML = '';
  });

  it('does not download the SDK on iOS', async () => {
    expect(await loadCastSdk(makeWin(UA.safariIphone), document)).toBe(false);
    expect(document.querySelector(`script[src="${CAST_SDK_URL}"]`)).toBeNull();
  });

  it('injects the SDK once and resolves when Cast is available', async () => {
    const win = makeWin(UA.chromeAndroid);
    const p1 = loadCastSdk(win, document);
    const p2 = loadCastSdk(win, document);
    expect(
      document.querySelectorAll(`script[src="${CAST_SDK_URL}"]`)
    ).toHaveLength(1);
    win.cast = { framework: {} };
    win.__onGCastApiAvailable?.(true);
    expect(await p1).toBe(true);
    expect(p2).toBe(p1);
  });

  it('skips the download when the SDK is already on the page', async () => {
    const win = makeWin(UA.chromeMac);
    win.cast = { framework: {} };
    win.chrome = { cast: {} };
    expect(await loadCastSdk(win, document)).toBe(true);
    expect(document.querySelector('script')).toBeNull();
  });

  it('resolves false (and allows a retry) when Cast is unavailable', async () => {
    const win = makeWin(UA.chromeMac);
    const p = loadCastSdk(win, document);
    win.__onGCastApiAvailable?.(false);
    expect(await p).toBe(false);
    expect(loadCastSdk(win, document)).not.toBe(p);
  });

  it('resolves false when the script fails to load or never answers', async () => {
    const win = makeWin(UA.chromeMac);
    const p = loadCastSdk(win, document);
    (document.querySelector('script') as HTMLScriptElement).onerror?.(
      new Event('error')
    );
    expect(await p).toBe(false);

    resetCastSdkForTests();
    jest.useFakeTimers();
    const slow = loadCastSdk(makeWin(UA.chromeMac), document, 50);
    jest.advanceTimersByTime(60);
    expect(await slow).toBe(false);
    jest.useRealTimers();
  });
});
