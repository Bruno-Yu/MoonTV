import {
  aggregateSearchResults,
  getCategoryCounts,
  paginate,
} from '../search-view';

const result = (overrides: Record<string, unknown> = {}) => ({
  id: '1',
  title: '進擊的巨人',
  poster: '',
  episodes: ['episode'],
  source: 'a',
  source_name: '來源 A',
  year: '2023',
  type_name: '動畫',
  ...overrides,
});

test('aggregates equivalent titles and exposes only real source names', () => {
  const groups = aggregateSearchResults(
    [
      result(),
      result({ id: '2', source: 'b', source_name: '來源 B' }),
      result({ id: '3', title: '巨人紀錄', year: '2024' }),
    ],
    '進擊的巨人'
  );

  expect(groups).toHaveLength(2);
  expect(groups[0].primary.title).toBe('進擊的巨人');
  expect(groups[0].sourceNames).toEqual(['來源 A', '來源 B']);
  expect(getCategoryCounts(groups)).toEqual({ 動畫: 2 });
});

test('paginates and clamps pages without losing the total', () => {
  const data = Array.from({ length: 12 }, (_, index) => index + 1);
  expect(paginate(data, 2, 5)).toEqual({
    items: [6, 7, 8, 9, 10],
    page: 2,
    totalPages: 3,
    totalItems: 12,
  });
  expect(paginate(data, 99, 5).page).toBe(3);
});
