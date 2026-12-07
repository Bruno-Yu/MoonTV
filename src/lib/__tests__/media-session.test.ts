// Lock-screen controls must drive the same player the page shows, and must
// not offer "previous" on episode 1 or "next" on the last episode.
import {
  bindMediaSession,
  buildMetadataInit,
  DEFAULT_SEEK_OFFSET,
  isPictureInPictureSupported,
  updatePositionState,
} from '@/lib/media-session';

type Handler = ((d: Partial<MediaSessionActionDetails>) => void) | null;

function fakeSession(unsupported: string[] = []) {
  const handlers: Record<string, Handler> = {};
  const ms = {
    metadata: null as unknown,
    setActionHandler: jest.fn((action: string, h: Handler) => {
      if (unsupported.includes(action)) throw new TypeError('unsupported');
      handlers[action] = h;
    }),
    setPositionState: jest.fn(),
  };
  return { ms: ms as unknown as MediaSession, raw: ms, handlers };
}

class FakeMetadata {
  constructor(public init: MediaMetadataInit) {}
}
const Ctor = FakeMetadata as unknown as typeof MediaMetadata;

const controls = () => ({
  play: jest.fn(),
  pause: jest.fn(),
  seekBy: jest.fn(),
  seekTo: jest.fn(),
  previousEpisode: jest.fn(),
  nextEpisode: jest.fn(),
});

describe('buildMetadataInit', () => {
  it('names the episode for a series', () => {
    expect(
      buildMetadataInit({
        title: '繁花',
        episodeIndex: 2,
        totalEpisodes: 30,
        poster: 'https://img.example/p.jpg',
        sourceName: '非凡資源',
      })
    ).toEqual({
      title: '繁花 第 3 集',
      artist: '非凡資源',
      album: 'MoonTV',
      artwork: [{ src: 'https://img.example/p.jpg', sizes: '512x512' }],
    });
  });

  it('uses the plain title for a film and upgrades http artwork', () => {
    const m = buildMetadataInit({
      title: '沙丘',
      episodeIndex: 0,
      totalEpisodes: 1,
      poster: 'http://img.example/p.jpg',
    });
    expect(m.title).toBe('沙丘');
    expect(m.artist).toBe('MoonTV');
    expect(m.artwork).toEqual([
      { src: 'https://img.example/p.jpg', sizes: '512x512' },
    ]);
  });

  it('omits artwork it cannot load', () => {
    for (const poster of [undefined, '', 'data:image/png;base64,x']) {
      expect(
        buildMetadataInit({
          title: 'x',
          episodeIndex: 0,
          totalEpisodes: 1,
          poster,
        }).artwork
      ).toEqual([]);
    }
  });
});

describe('bindMediaSession', () => {
  const info = { title: '繁花', episodeIndex: 1, totalEpisodes: 3 };

  it('routes lock-screen actions to the player', () => {
    const { ms, raw, handlers } = fakeSession();
    const c = controls();
    bindMediaSession(ms, info, c, Ctor);

    expect((raw.metadata as FakeMetadata).init.title).toBe('繁花 第 2 集');
    handlers.play?.({});
    handlers.pause?.({});
    handlers.seekbackward?.({});
    handlers.seekforward?.({ seekOffset: 30 });
    handlers.seekto?.({ seekTime: 42 });
    handlers.seekto?.({});
    handlers.previoustrack?.({});
    handlers.nexttrack?.({});

    expect(c.play).toHaveBeenCalled();
    expect(c.pause).toHaveBeenCalled();
    expect(c.seekBy.mock.calls).toEqual([[-DEFAULT_SEEK_OFFSET], [30]]);
    expect(c.seekTo.mock.calls).toEqual([[42]]);
    expect(c.previousEpisode).toHaveBeenCalled();
    expect(c.nextEpisode).toHaveBeenCalled();
  });

  it('hides previous / next when there is no such episode', () => {
    const { ms, handlers } = fakeSession();
    bindMediaSession(
      ms,
      info,
      { ...controls(), previousEpisode: null, nextEpisode: null },
      Ctor
    );
    expect(handlers.previoustrack).toBeNull();
    expect(handlers.nexttrack).toBeNull();
  });

  it('tolerates browsers missing some actions or MediaMetadata', () => {
    const { ms, raw, handlers } = fakeSession(['seekto', 'previoustrack']);
    expect(() =>
      bindMediaSession(ms, info, controls(), undefined)
    ).not.toThrow();
    expect(raw.metadata).toBeNull();
    expect(handlers.play).toBeInstanceOf(Function);

    const Throwing = function () {
      throw new Error('bad artwork');
    } as unknown as typeof MediaMetadata;
    expect(() =>
      bindMediaSession(ms, info, controls(), Throwing)
    ).not.toThrow();
  });

  it('cleans up so the next page does not control a dead player', () => {
    const { ms, raw, handlers } = fakeSession();
    const cleanup = bindMediaSession(ms, info, controls(), Ctor);
    cleanup();
    expect(raw.metadata).toBeNull();
    expect(Object.values(handlers).every((h) => h === null)).toBe(true);
  });

  it('is a no-op without the API', () => {
    const cleanup = bindMediaSession(undefined, info, controls());
    expect(() => cleanup()).not.toThrow();
  });
});

describe('updatePositionState', () => {
  it('reports duration, clamped position and rate', () => {
    const { ms, raw } = fakeSession();
    updatePositionState(ms, { duration: 100, position: 120, playbackRate: 0 });
    expect(raw.setPositionState).toHaveBeenCalledWith({
      duration: 100,
      position: 100,
      playbackRate: 1,
    });
  });

  it('skips values the API would reject', () => {
    const { ms, raw } = fakeSession();
    updatePositionState(ms, { duration: NaN, position: 1, playbackRate: 1 });
    updatePositionState(ms, {
      duration: Infinity,
      position: 1,
      playbackRate: 1,
    });
    updatePositionState(ms, { duration: 10, position: -1, playbackRate: 1 });
    updatePositionState(undefined, {
      duration: 10,
      position: 1,
      playbackRate: 1,
    });
    expect(raw.setPositionState).not.toHaveBeenCalled();

    raw.setPositionState.mockImplementation(() => {
      throw new TypeError('x');
    });
    expect(() =>
      updatePositionState(ms, { duration: 10, position: 1, playbackRate: 2 })
    ).not.toThrow();
  });
});

describe('isPictureInPictureSupported', () => {
  const doc = (enabled?: boolean) =>
    ({ pictureInPictureEnabled: enabled } as unknown as Document);

  it('uses the standard API (Chrome, Edge, desktop Safari)', () => {
    expect(isPictureInPictureSupported(doc(true))).toBe(true);
    expect(
      isPictureInPictureSupported(doc(true), {
        disablePictureInPicture: true,
      } as HTMLVideoElement)
    ).toBe(false);
  });

  it('falls back to the WebKit presentation mode (older iOS)', () => {
    const video = {
      webkitSupportsPresentationMode: (m: string) => m === 'picture-in-picture',
    } as unknown as HTMLVideoElement;
    expect(isPictureInPictureSupported(doc(false), video)).toBe(true);
  });

  it('hides the button elsewhere (e.g. Firefox, no API)', () => {
    expect(isPictureInPictureSupported(doc(false))).toBe(false);
    expect(isPictureInPictureSupported(undefined)).toBe(false);
  });
});
