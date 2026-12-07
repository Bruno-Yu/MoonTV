// Preloading the next episode must make episode N+1 start fast without
// turning into a second download of a whole episode on a metered phone plan.
import {
  parsePlaylist,
  PRELOAD_LEAD_SECONDS,
  PRELOAD_SEGMENT_COUNT,
  preloadEpisodeStart,
  shouldPreloadNextEpisode,
} from '@/lib/next-episode-preload';

describe('shouldPreloadNextEpisode', () => {
  const base = {
    currentTime: 1300,
    duration: 1350,
    hasNextEpisode: true,
    alreadyPreloaded: false,
  };

  it('fires inside the last minute of an episode', () => {
    expect(shouldPreloadNextEpisode(base)).toBe(true);
    expect(
      shouldPreloadNextEpisode({
        ...base,
        currentTime: 1350 - PRELOAD_LEAD_SECONDS,
      })
    ).toBe(true);
  });

  it('does not fire earlier than that', () => {
    expect(
      shouldPreloadNextEpisode({
        ...base,
        currentTime: 1350 - PRELOAD_LEAD_SECONDS - 1,
      })
    ).toBe(false);
    expect(shouldPreloadNextEpisode({ ...base, currentTime: 0 })).toBe(false);
  });

  it('fires once per episode', () => {
    expect(shouldPreloadNextEpisode({ ...base, alreadyPreloaded: true })).toBe(
      false
    );
  });

  it('does nothing on the last episode or when Data Saver is on', () => {
    expect(shouldPreloadNextEpisode({ ...base, hasNextEpisode: false })).toBe(
      false
    );
    expect(shouldPreloadNextEpisode({ ...base, saveData: true })).toBe(false);
  });

  it('ignores an unknown or finished duration', () => {
    for (const duration of [NaN, Infinity, 0]) {
      expect(shouldPreloadNextEpisode({ ...base, duration })).toBe(false);
    }
    expect(shouldPreloadNextEpisode({ ...base, currentTime: 1350 })).toBe(
      false
    );
  });
});

describe('parsePlaylist', () => {
  it('resolves variant URIs of a master playlist', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720',
      '720/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2000000',
      'https://other.example/1080/index.m3u8',
    ].join('\n');
    expect(parsePlaylist(text, 'https://cdn.example/ep2/index.m3u8')).toEqual({
      kind: 'master',
      variants: [
        'https://cdn.example/ep2/720/index.m3u8',
        'https://other.example/1080/index.m3u8',
      ],
    });
  });

  it('lists media segments and the fMP4 init segment', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:6.0,',
      'seg0.m4s',
      '#EXT-X-DISCONTINUITY',
      '#EXTINF:6.0,',
      '/abs/seg1.m4s',
      '#EXT-X-ENDLIST',
    ].join('\r\n');
    expect(parsePlaylist(text, 'https://cdn.example/a/b.m3u8')).toEqual({
      kind: 'media',
      segments: [
        'https://cdn.example/a/seg0.m4s',
        'https://cdn.example/abs/seg1.m4s',
      ],
      initSegment: 'https://cdn.example/a/init.mp4',
      byteRange: false,
    });
  });

  it('flags byte-range playlists (one big file per episode)', () => {
    const text = [
      '#EXTM3U',
      '#EXTINF:10,',
      '#EXT-X-BYTERANGE:1000000@0',
      'movie.mp4',
    ].join('\n');
    const parsed = parsePlaylist(text, 'https://cdn.example/x.m3u8');
    expect(parsed.kind === 'media' && parsed.byteRange).toBe(true);
    const mapRange = parsePlaylist(
      '#EXTM3U\n#EXT-X-MAP:URI="movie.mp4",BYTERANGE="800@0"\n#EXTINF:4,\nseg.m4s',
      'https://cdn.example/x.m3u8'
    );
    expect(mapRange.kind === 'media' && mapRange.byteRange).toBe(true);
  });

  it('skips URIs that cannot be resolved', () => {
    const parsed = parsePlaylist(
      '#EXTINF:4,\nhttp://[bad\nok.ts',
      'https://c.example/p.m3u8'
    );
    expect(parsed).toMatchObject({ segments: ['https://c.example/ok.ts'] });
  });
});

type Route = { status?: number; body?: string; length?: number };

function fakeFetch(routes: Record<string, Route>) {
  const calls: string[] = [];
  const cancelled: string[] = [];
  const impl = jest.fn(async (url: string) => {
    calls.push(url);
    const r = routes[url];
    if (!r) throw new TypeError('network error');
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      url,
      headers: new Headers(
        r.length !== undefined ? { 'content-length': String(r.length) } : {}
      ),
      text: async () => r.body ?? '',
      arrayBuffer: async () => new ArrayBuffer(8),
      body: { cancel: async () => void cancelled.push(url) },
    } as unknown as Response;
  });
  return { impl: impl as unknown as typeof fetch, calls, cancelled };
}

const media = (n: number) =>
  [
    '#EXTM3U',
    ...Array.from({ length: n }, (_, i) => `#EXTINF:6,\ns${i}.ts`),
    '#EXT-X-ENDLIST',
  ].join('\n');

describe('preloadEpisodeStart', () => {
  const ep = 'https://cdn.example/ep2/index.m3u8';

  it('fetches only the playlist and the first few segments', async () => {
    const routes: Record<string, Route> = { [ep]: { body: media(400) } };
    for (let i = 0; i < 400; i++)
      routes[`https://cdn.example/ep2/s${i}.ts`] = {};
    const f = fakeFetch(routes);

    const r = await preloadEpisodeStart(ep, { fetchImpl: f.impl });

    expect(r.playlists).toEqual([ep]);
    expect(r.segments).toEqual(
      Array.from(
        { length: PRELOAD_SEGMENT_COUNT },
        (_, i) => `https://cdn.example/ep2/s${i}.ts`
      )
    );
    expect(f.calls).toHaveLength(1 + PRELOAD_SEGMENT_COUNT);
  });

  it('follows a master playlist to its first variant', async () => {
    const variant = 'https://cdn.example/ep2/hd/index.m3u8';
    const f = fakeFetch({
      [ep]: { body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhd/index.m3u8' },
      [variant]: { body: media(2) },
      'https://cdn.example/ep2/hd/s0.ts': {},
      'https://cdn.example/ep2/hd/s1.ts': {},
    });
    const r = await preloadEpisodeStart(ep, { fetchImpl: f.impl });
    expect(r.playlists).toEqual([ep, variant]);
    expect(r.segments).toHaveLength(2);
  });

  it('downloads no media for a byte-range (single file) playlist', async () => {
    const f = fakeFetch({
      [ep]: { body: '#EXTM3U\n#EXTINF:10,\n#EXT-X-BYTERANGE:100@0\nmovie.mp4' },
    });
    const r = await preloadEpisodeStart(ep, { fetchImpl: f.impl });
    expect(r.segments).toEqual([]);
    expect(f.calls).toEqual([ep]);
  });

  it('skips a segment that is suspiciously large', async () => {
    const f = fakeFetch({
      [ep]: { body: media(2) },
      'https://cdn.example/ep2/s0.ts': { length: 500 * 1024 * 1024 },
      'https://cdn.example/ep2/s1.ts': { length: 1000 },
    });
    const r = await preloadEpisodeStart(ep, { fetchImpl: f.impl });
    expect(r.segments).toEqual(['https://cdn.example/ep2/s1.ts']);
    expect(f.cancelled).toEqual(['https://cdn.example/ep2/s0.ts']);
  });

  it('gives up quietly on errors', async () => {
    const notFound = fakeFetch({ [ep]: { status: 404 } });
    expect(await preloadEpisodeStart(ep, { fetchImpl: notFound.impl })).toEqual(
      {
        playlists: [],
        segments: [],
      }
    );

    const emptyMaster = fakeFetch({
      [ep]: { body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1' },
    });
    expect(
      (await preloadEpisodeStart(ep, { fetchImpl: emptyMaster.impl })).segments
    ).toEqual([]);

    const offline = fakeFetch({});
    expect(
      (await preloadEpisodeStart(ep, { fetchImpl: offline.impl })).playlists
    ).toEqual([]);

    const masterLoop = fakeFetch({
      [ep]: { body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nindex.m3u8' },
    });
    expect(
      (await preloadEpisodeStart(ep, { fetchImpl: masterLoop.impl })).segments
    ).toEqual([]);
    expect(masterLoop.calls).toHaveLength(2);
  });

  it('stops fetching segments once aborted (user changed episode)', async () => {
    const controller = new AbortController();
    const f = fakeFetch({
      [ep]: { body: media(3) },
      'https://cdn.example/ep2/s0.ts': {},
      'https://cdn.example/ep2/s1.ts': {},
      'https://cdn.example/ep2/s2.ts': {},
    });
    const impl = (async (url: string, init?: RequestInit) => {
      const res = await f.impl(url, init);
      if (url.endsWith('s0.ts')) controller.abort();
      return res;
    }) as typeof fetch;
    const r = await preloadEpisodeStart(ep, {
      fetchImpl: impl,
      signal: controller.signal,
    });
    expect(r.segments).toEqual(['https://cdn.example/ep2/s0.ts']);
  });

  it('sends no cookies to the video CDN', async () => {
    const f = fakeFetch({ [ep]: { body: media(0) } });
    await preloadEpisodeStart(ep, { fetchImpl: f.impl });
    expect((f.impl as unknown as jest.Mock).mock.calls[0][1]).toMatchObject({
      mode: 'cors',
      credentials: 'omit',
    });
  });
});
