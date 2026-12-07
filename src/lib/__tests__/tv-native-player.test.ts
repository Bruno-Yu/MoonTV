import type { PlayRecord } from '@/lib/db.client';
import {
  type NativePlaybackContext,
  type NativeWindow,
  buildNativePlayPayload,
  canPlayNative,
  isProgressForContext,
  NATIVE_PROGRESS_CALLBACK,
  nativeProgressToPlayRecord,
  parseNativeProgress,
  persistNativeProgress,
  registerNativeProgressHandler,
  startNativePlayback,
  toAbsoluteMediaUrl,
} from '@/lib/tv-native-player';

const BASE = 'https://moontv.example/play?source=a&id=1';

const ctx: NativePlaybackContext = {
  source: 'heimuer',
  id: '42',
  title: '進擊的巨人',
  sourceName: '黑木耳',
  year: '2013',
  cover: 'https://img.example/p.jpg',
  totalEpisodes: 3,
};

function input(overrides: Record<string, unknown> = {}) {
  return {
    source: 'heimuer',
    id: '42',
    title: '進擊的巨人',
    sourceName: '黑木耳',
    year: '2013',
    poster: 'https://img.example/p.jpg',
    episodes: [
      'https://cdn.example/1.m3u8',
      'https://cdn.example/2.m3u8',
      'https://cdn.example/3.m3u8',
    ],
    episodeIndex: 1,
    resumeSeconds: 125.7,
    base: BASE,
    ...overrides,
  };
}

// A fake window: only the parts the module touches.
function fakeWindow(androidTV?: Record<string, unknown>) {
  return { AndroidTV: androidTV } as unknown as NativeWindow;
}

describe('canPlayNative — the handoff only happens inside the TV app', () => {
  it('is false in a normal browser (no bridge)', () => {
    expect(canPlayNative(fakeWindow(undefined))).toBe(false);
    expect(canPlayNative(null)).toBe(false);
  });

  it('is false for an older APK whose bridge has no playNative', () => {
    expect(canPlayNative(fakeWindow({ dispatchKeyEvent: jest.fn() }))).toBe(
      false
    );
  });

  it('is true when the bridge exposes playNative', () => {
    expect(canPlayNative(fakeWindow({ playNative: jest.fn() }))).toBe(true);
  });

  it('is false in the jsdom test window by default', () => {
    expect(canPlayNative()).toBe(false);
  });
});

describe('toAbsoluteMediaUrl', () => {
  it('keeps absolute http(s) URLs', () => {
    expect(toAbsoluteMediaUrl('http://a.example/x.m3u8', BASE)).toBe(
      'http://a.example/x.m3u8'
    );
  });

  it('resolves relative URLs against the page (native player has no base)', () => {
    expect(toAbsoluteMediaUrl('/api/proxy?u=1', BASE)).toBe(
      'https://moontv.example/api/proxy?u=1'
    );
  });

  it('rejects empty, non-http and malformed URLs', () => {
    expect(toAbsoluteMediaUrl('', BASE)).toBeNull();
    expect(toAbsoluteMediaUrl('   ', BASE)).toBeNull();
    expect(toAbsoluteMediaUrl('javascript:alert(1)', BASE)).toBeNull();
    expect(toAbsoluteMediaUrl('file:///etc/passwd', BASE)).toBeNull();
    expect(toAbsoluteMediaUrl('http://[bad', BASE)).toBeNull();
  });
});

describe('buildNativePlayPayload', () => {
  it('has exactly the agreed fields, and nothing secret', () => {
    const payload = buildNativePlayPayload(input());
    expect(payload).toEqual({
      version: 1,
      source: 'heimuer',
      id: '42',
      title: '進擊的巨人',
      sourceName: '黑木耳',
      year: '2013',
      poster: 'https://img.example/p.jpg',
      episodeIndex: 1,
      episodes: [
        'https://cdn.example/1.m3u8',
        'https://cdn.example/2.m3u8',
        'https://cdn.example/3.m3u8',
      ],
      resumeSeconds: 125,
    });
    const json = JSON.stringify(payload);
    expect(json).not.toMatch(/cookie|token|password|auth/i);
  });

  it('does not read document.cookie into the payload', () => {
    document.cookie = 'auth=secret-value';
    const json = JSON.stringify(buildNativePlayPayload(input()));
    expect(json).not.toContain('secret-value');
  });

  it('keeps episode positions aligned when one URL is unusable', () => {
    const payload = buildNativePlayPayload(
      input({ episodes: ['ftp://x/1', 'https://cdn.example/2.m3u8', ''] })
    );
    expect(payload?.episodes).toEqual(['', 'https://cdn.example/2.m3u8', '']);
    expect(payload?.episodeIndex).toBe(1);
  });

  it('returns null when the selected episode cannot play', () => {
    expect(
      buildNativePlayPayload(input({ episodes: ['https://a/1', 'bad:'] }))
    ).toBeNull();
  });

  it('returns null for missing source/id, empty lists or a bad index', () => {
    expect(buildNativePlayPayload(input({ source: '' }))).toBeNull();
    expect(buildNativePlayPayload(input({ id: '' }))).toBeNull();
    expect(buildNativePlayPayload(input({ episodes: [] }))).toBeNull();
    expect(buildNativePlayPayload(input({ episodes: undefined }))).toBeNull();
    expect(buildNativePlayPayload(input({ episodeIndex: 3 }))).toBeNull();
    expect(buildNativePlayPayload(input({ episodeIndex: -1 }))).toBeNull();
    expect(buildNativePlayPayload(input({ episodeIndex: 0.5 }))).toBeNull();
  });

  it('normalises the resume position', () => {
    expect(
      buildNativePlayPayload(input({ resumeSeconds: null }))?.resumeSeconds
    ).toBe(0);
    expect(
      buildNativePlayPayload(input({ resumeSeconds: -5 }))?.resumeSeconds
    ).toBe(0);
    expect(
      buildNativePlayPayload(input({ resumeSeconds: NaN }))?.resumeSeconds
    ).toBe(0);
  });

  it('drops a poster that is not http(s)', () => {
    expect(buildNativePlayPayload(input({ poster: '' }))?.poster).toBe('');
  });
});

describe('startNativePlayback', () => {
  const payload = buildNativePlayPayload(input())!;

  it('passes the payload as JSON to AndroidTV.playNative', () => {
    const playNative = jest.fn().mockReturnValue(true);
    expect(startNativePlayback(payload, fakeWindow({ playNative }))).toBe(true);
    expect(playNative).toHaveBeenCalledTimes(1);
    expect(JSON.parse(playNative.mock.calls[0][0])).toEqual(payload);
  });

  it('calls playNative as a method of the bridge object', () => {
    const bridge = {
      calledOn: null as unknown,
      playNative(this: unknown) {
        bridge.calledOn = this;
        return true;
      },
    };
    startNativePlayback(payload, fakeWindow(bridge));
    expect(bridge.calledOn).toBe(bridge);
  });

  it('does nothing and reports false outside the TV app', () => {
    expect(startNativePlayback(payload, fakeWindow(undefined))).toBe(false);
    expect(startNativePlayback(payload, null)).toBe(false);
  });

  it('reports false when the app refuses or throws', () => {
    expect(
      startNativePlayback(payload, fakeWindow({ playNative: () => false }))
    ).toBe(false);
    expect(
      startNativePlayback(
        payload,
        fakeWindow({
          playNative: () => {
            throw new Error('bridge gone');
          },
        })
      )
    ).toBe(false);
  });

  it('treats a void return (older bridge style) as accepted', () => {
    expect(
      startNativePlayback(payload, fakeWindow({ playNative: () => undefined }))
    ).toBe(true);
  });
});

describe('parseNativeProgress', () => {
  const good = {
    source: 'heimuer',
    id: '42',
    episodeIndex: 2,
    positionSeconds: 61.5,
    durationSeconds: 1400,
    reason: 'tick',
  };

  it('accepts the JSON string the app sends', () => {
    expect(parseNativeProgress(JSON.stringify(good))).toEqual(good);
  });

  it('accepts an object and numeric strings', () => {
    expect(
      parseNativeProgress({ ...good, positionSeconds: '10', reason: 'exit' })
    ).toEqual({ ...good, positionSeconds: 10, reason: 'exit' });
  });

  it('keeps a (truncated) error message', () => {
    const p = parseNativeProgress({
      ...good,
      reason: 'error',
      error: 'x'.repeat(500),
    });
    expect(p?.error).toHaveLength(300);
  });

  it.each([
    ['not json', '{oops'],
    ['null', null],
    ['a number', 5],
    ['missing source', { ...good, source: '' }],
    ['missing id', { ...good, id: undefined }],
    ['negative episode', { ...good, episodeIndex: -1 }],
    ['fractional episode', { ...good, episodeIndex: 1.5 }],
    ['NaN position', { ...good, positionSeconds: 'abc' }],
    ['missing duration', { ...good, durationSeconds: undefined }],
    ['unknown reason', { ...good, reason: 'hack' }],
  ])('rejects %s', (_name, raw) => {
    expect(parseNativeProgress(raw)).toBeNull();
  });
});

describe('progress write-back to play records', () => {
  const progress = {
    source: 'heimuer',
    id: '42',
    episodeIndex: 2,
    positionSeconds: 61.9,
    durationSeconds: 1400.2,
    reason: 'tick' as const,
  };

  it('maps to the same record shape the web player saves (1-based episode)', () => {
    expect(nativeProgressToPlayRecord(progress, ctx, 1234)).toEqual({
      title: '進擊的巨人',
      source_name: '黑木耳',
      year: '2013',
      cover: 'https://img.example/p.jpg',
      index: 3,
      total_episodes: 3,
      play_time: 61,
      total_time: 1400,
      save_time: 1234,
    });
  });

  it('skips the first second and unknown durations, like the web player', () => {
    expect(
      nativeProgressToPlayRecord({ ...progress, positionSeconds: 0.5 }, ctx)
    ).toBeNull();
    expect(
      nativeProgressToPlayRecord({ ...progress, durationSeconds: 0 }, ctx)
    ).toBeNull();
    expect(
      nativeProgressToPlayRecord(progress, { ...ctx, title: '' })
    ).toBeNull();
  });

  it('falls back to one episode when the total is unknown', () => {
    expect(
      nativeProgressToPlayRecord(progress, { ...ctx, totalEpisodes: 0 })
        ?.total_episodes
    ).toBe(1);
  });

  it('saves through the play-record writer under source+id', async () => {
    const save = jest.fn<Promise<void>, [string, string, PlayRecord]>(() =>
      Promise.resolve()
    );
    const record = await persistNativeProgress(progress, ctx, save, 99);
    expect(save).toHaveBeenCalledWith('heimuer', '42', record);
    expect(record?.play_time).toBe(61);
    expect(record?.index).toBe(3);
  });

  it('ignores progress for another source (stale after 換源)', async () => {
    const save = jest.fn(() => Promise.resolve());
    expect(
      await persistNativeProgress({ ...progress, source: 'other' }, ctx, save)
    ).toBeNull();
    expect(
      await persistNativeProgress({ ...progress, id: '7' }, ctx, save)
    ).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('ignores an episode index beyond the list', async () => {
    const save = jest.fn(() => Promise.resolve());
    expect(
      await persistNativeProgress({ ...progress, episodeIndex: 3 }, ctx, save)
    ).toBeNull();
    expect(save).not.toHaveBeenCalled();
    // With no known episode list the index cannot be checked.
    expect(
      isProgressForContext(
        { ...progress, episodeIndex: 9 },
        {
          ...ctx,
          totalEpisodes: 0,
        }
      )
    ).toBe(true);
  });

  it('does not save too-early progress', async () => {
    const save = jest.fn(() => Promise.resolve());
    expect(
      await persistNativeProgress(
        { ...progress, positionSeconds: 0 },
        ctx,
        save
      )
    ).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('propagates a failed save so the caller can log it', async () => {
    const save = jest.fn(() => Promise.reject(new Error('401')));
    await expect(persistNativeProgress(progress, ctx, save)).rejects.toThrow(
      '401'
    );
  });
});

describe('registerNativeProgressHandler', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>)[
      NATIVE_PROGRESS_CALLBACK
    ];
  });

  it('installs the global callback the app calls, and parses its JSON', () => {
    const handler = jest.fn();
    const cleanup = registerNativeProgressHandler(handler);
    const cb = (window as unknown as Record<string, (raw: unknown) => void>)[
      NATIVE_PROGRESS_CALLBACK
    ];
    cb(
      JSON.stringify({
        source: 's',
        id: 'i',
        episodeIndex: 0,
        positionSeconds: 12,
        durationSeconds: 100,
        reason: 'exit',
      })
    );
    cb('garbage');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].reason).toBe('exit');
    cleanup();
    expect(
      (window as unknown as Record<string, unknown>)[NATIVE_PROGRESS_CALLBACK]
    ).toBeUndefined();
  });

  it('cleanup leaves a newer handler in place', () => {
    const first = registerNativeProgressHandler(jest.fn());
    registerNativeProgressHandler(jest.fn());
    first();
    expect(
      (window as unknown as Record<string, unknown>)[NATIVE_PROGRESS_CALLBACK]
    ).toBeInstanceOf(Function);
  });

  it('is a no-op without a window', () => {
    expect(registerNativeProgressHandler(jest.fn(), null)()).toBeUndefined();
  });
});
