import { toHomeFavoriteItems, toHomePlayItems } from '@/lib/home-data';

const record = (save_time: number, play_time = 30, total_time = 100) => ({
  title: `片名 ${save_time}`,
  source_name: '來源',
  year: '2026',
  cover: '',
  index: 2,
  total_episodes: 12,
  play_time,
  total_time,
  save_time,
});

it('maps real play records newest-first with bounded progress', () => {
  const items = toHomePlayItems({
    'a+1': record(1),
    'b+2': record(3, 250, 100),
    invalid: record(9),
  });

  expect(items.map((item) => item.key)).toEqual(['b+2', 'a+1']);
  expect(items[0]).toMatchObject({ source: 'b', id: '2', progress: 100 });
});

it('joins favorites to their real current episode', () => {
  const favorites = {
    'a+1': {
      title: '收藏片',
      source_name: '來源',
      year: '2025',
      cover: '',
      total_episodes: 10,
      save_time: 5,
    },
  };

  expect(toHomeFavoriteItems(favorites, { 'a+1': record(2) })[0]).toMatchObject(
    { source: 'a', id: '1', currentEpisode: 2 }
  );
});
