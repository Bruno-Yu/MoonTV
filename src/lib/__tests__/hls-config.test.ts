// Guard rails for the playback buffer: every source is on-demand video
// watched on phones, so the config must favour riding out network dips while
// staying inside mobile browsers' media-memory limits.
import { HLS_PLAYBACK_CONFIG as c } from '@/lib/hls-config';

describe('HLS_PLAYBACK_CONFIG', () => {
  it('is tuned for on-demand video, not low-latency live', () => {
    expect(c.lowLatencyMode).toBe(false);
  });

  it('buffers ahead long enough to survive a ~30 s connection drop', () => {
    expect(c.maxBufferLength).toBeGreaterThanOrEqual(45);
    expect(c.maxMaxBufferLength).toBeGreaterThanOrEqual(c.maxBufferLength);
  });

  // hls.js default (600 s) downloaded ~8 minutes ahead on low-bitrate sources,
  // wasted mobile data whenever the viewer stopped early.
  it('caps how far ahead it downloads to a few minutes', () => {
    expect(c.maxMaxBufferLength).toBeLessThanOrEqual(180);
  });

  it('stays under the ~100 MB where iOS starts evicting media buffers', () => {
    expect(c.maxBufferSize).toBeLessThanOrEqual(80 * 1000 * 1000);
  });

  it('keeps enough back buffer for the 10 s rewind shortcut', () => {
    expect(c.backBufferLength).toBeGreaterThanOrEqual(10);
    expect(c.backBufferLength).toBeLessThan(c.maxBufferLength);
  });
});
