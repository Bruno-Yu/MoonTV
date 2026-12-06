import { act, fireEvent, render, screen } from '@testing-library/react';

import { loadZhConverter, Zh } from '@/lib/zh-display';

import VideoCard from '@/components/VideoCard';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

jest.mock('@/lib/db.client', () => ({
  deletePlayRecord: jest.fn(),
  isFavorited: jest.fn().mockResolvedValue(false),
  toggleFavorite: jest.fn(),
}));

// Sources return Simplified Chinese. Bruno reads Traditional (Taiwan), so the
// screen converts by phrase, not by character: a per-character table turns
// 发现 into 髮現 and 皇后 into 皇後, which is wrong on a title.
describe('zh-display conversion', () => {
  it('converts by phrase with Taiwan characters', async () => {
    const convert = await loadZhConverter();
    expect(convert('发现')).toBe('發現');
    expect(convert('头发')).toBe('頭髮');
    expect(convert('皇后')).toBe('皇后');
    expect(convert('面对面')).toBe('面對面');
    expect(convert('长津湖之水门桥')).toBe('長津湖之水門橋');
  });

  it('leaves Latin text, digits and existing Traditional text alone', async () => {
    const convert = await loadZhConverter();
    expect(convert('Friends S01 2024')).toBe('Friends S01 2024');
    expect(convert('漫長的季節')).toBe('漫長的季節');
  });

  it('renders converted text once the dictionary is loaded', async () => {
    render(<Zh>{'流浪地球2：发现'}</Zh>);
    await act(async () => {
      await loadZhConverter();
    });
    expect(screen.getByText('流浪地球2：發現')).toBeInTheDocument();
  });
});

// Display only: data that drives logic must keep the source's original text,
// or search, history keys and same-title matching would silently break.
describe('VideoCard keeps raw titles for logic', () => {
  beforeAll(async () => {
    await loadZhConverter();
  });

  it('shows Traditional but navigates with the original Simplified title', async () => {
    push.mockClear();
    render(
      <VideoCard
        from='search'
        title='长津湖之水门桥'
        source='s1'
        id='42'
        source_name='电影天堂资源'
      />
    );
    // Title appears twice: the caption and the text cover (no poster here).
    const titles = await screen.findAllByText('長津湖之水門橋');
    expect(titles.length).toBeGreaterThan(0);
    expect(screen.getByText('電影天堂資源')).toBeInTheDocument();
    expect(screen.queryByText('长津湖之水门桥')).not.toBeInTheDocument();

    fireEvent.click(titles[titles.length - 1]);
    expect(push).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(push.mock.calls[0][0] as string);
    expect(url).toContain('title=长津湖之水门桥');
    expect(url).not.toContain('長津湖');
  });
});
