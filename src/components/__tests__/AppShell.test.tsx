import { render, screen, within } from '@testing-library/react';

import PageLayout from '@/components/PageLayout';

const back = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => '/search',
  useRouter: () => ({ back }),
}));

describe('Marquee app shell', () => {
  it('exposes the compact primary desktop navigation', () => {
    render(<PageLayout activePath='/search'>內容</PageLayout>);

    const navigation = screen.getByRole('navigation', { name: '主要導覽' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(4);
    expect(
      within(navigation).getByRole('link', { name: '收藏' })
    ).toHaveAttribute('href', '/?tab=favorites');
  });

  it('exposes exactly five mobile destinations (片庫 added 2026-12-06) with current-page semantics', () => {
    render(<PageLayout activePath='/search'>內容</PageLayout>);

    const navigation = screen.getByRole('navigation', { name: '手機導覽' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(5);
    expect(
      within(navigation).getByRole('link', { name: '搜尋' })
    ).toHaveAttribute('aria-current', 'page');
  });
});
