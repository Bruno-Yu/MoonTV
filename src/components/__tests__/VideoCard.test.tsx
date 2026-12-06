import { render, screen } from '@testing-library/react';

import VideoCard from '@/components/VideoCard';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/lib/db.client', () => ({
  deletePlayRecord: jest.fn(),
  isFavorited: jest.fn().mockResolvedValue(false),
  toggleFavorite: jest.fn(),
}));

// Direction A allows a single amber accent. The legacy pink score circle and
// green episode circle competed with the poster and broke that rule.
const legacyColor = /bg-(pink|green)-\d+/;

describe('VideoCard badges', () => {
  it('shows the real Douban score as an amber badge', () => {
    render(
      <VideoCard from='douban' title='兩京十五日' douban_id='1' rate='6.6' />
    );
    const badge = screen.getByTestId('video-card-rating');
    expect(badge).toHaveTextContent('6.6');
    expect(badge.className).toContain('text-cinema-accent');
    expect(badge.className).not.toMatch(legacyColor);
  });

  it('labels the episode count in a quiet corner apart from the score', () => {
    render(
      <VideoCard
        from='search'
        title='漫長的季節'
        source='s1'
        id='1'
        source_name='來源'
        episodes={18}
      />
    );
    const badge = screen.getByTestId('video-card-episodes');
    expect(badge).toHaveTextContent('18 集');
    expect(badge.className).toContain('bottom-2');
    expect(badge.className).not.toMatch(legacyColor);
  });

  it('shows playback position against the total for history cards', () => {
    render(
      <VideoCard
        from='playrecord'
        title='漫長的季節'
        source='s1'
        id='1'
        episodes={18}
        currentEpisode={3}
        progress={40}
      />
    );
    expect(screen.getByTestId('video-card-episodes')).toHaveTextContent('3/18');
  });
});
