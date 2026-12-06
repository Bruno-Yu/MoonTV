import { render, screen } from '@testing-library/react';

import { EmptyState, LoadingPanel } from '../StatePanel';

test('empty state renders truthful copy and an optional action', () => {
  render(
    <EmptyState
      title='沒有搜尋結果'
      description='改用較短的片名。'
      action={{ label: '返回首頁', href: '/' }}
    />
  );
  expect(screen.getByTestId('empty-state')).toHaveTextContent('沒有搜尋結果');
  expect(screen.getByRole('link', { name: '返回首頁' })).toHaveAttribute(
    'href',
    '/'
  );
});

test('loading panel is announced as a status', () => {
  render(<LoadingPanel label='正在搜尋' />);
  expect(screen.getByRole('status')).toHaveTextContent('正在搜尋');
});
