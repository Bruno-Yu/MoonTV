import { fireEvent, render, screen } from '@testing-library/react';

import { PosterArtwork, TextCover } from '@/components/TextCover';

describe('TextCover', () => {
  it('renders real title metadata with an accessible image-equivalent label', () => {
    render(<TextCover title='海邊的曼徹斯特' year='2016' type='電影' />);

    expect(
      screen.getByRole('img', { name: '海邊的曼徹斯特文字封面' })
    ).toHaveTextContent('海邊的曼徹斯特');
    expect(screen.getByTestId('text-cover')).toHaveTextContent('2016 · 電影');
  });

  it('uses a deterministic palette for the same title', () => {
    const { rerender } = render(<TextCover title='霧港來信' />);
    const first = screen.getByTestId('text-cover').dataset.palette;
    rerender(<TextCover title='霧港來信' />);
    expect(screen.getByTestId('text-cover').dataset.palette).toBe(first);
  });
});

describe('PosterArtwork', () => {
  it('renders a text cover when the source is missing', () => {
    render(<PosterArtwork title='無海報影片' />);
    expect(
      screen.getByRole('img', { name: '無海報影片文字封面' })
    ).toBeVisible();
  });

  it('switches to the text cover when the image fails', () => {
    render(
      <PosterArtwork title='壞圖影片' src='https://example.test/bad.jpg' />
    );
    fireEvent.error(screen.getByRole('img', { name: '壞圖影片海報' }));
    expect(screen.getByRole('img', { name: '壞圖影片文字封面' })).toBeVisible();
  });
});
