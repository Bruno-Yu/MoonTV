import {
  homeCategoryLinks,
  homeDoubanRequests,
  toHomeFavoriteItems,
  toHomePlayItems,
} from '@/lib/home-data';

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

// Tags Douban's search_subjects endpoint actually serves. Any other tag (for
// example the Traditional 熱門 or the movie-only 华语 on tv) returns an empty
// list, which leaves the home rails blank in production.
const doubanTags: Record<string, string[]> = {
  movie: [
    '热门',
    '最新',
    '豆瓣高分',
    '冷门佳片',
    '华语',
    '欧美',
    '韩国',
    '日本',
  ],
  tv: [
    '热门',
    '美剧',
    '英剧',
    '韩剧',
    '日剧',
    '国产剧',
    '港剧',
    '日本动画',
    '综艺',
    '纪录片',
  ],
};

it('requests home rails and category links with tags Douban recognises', () => {
  const urls = [
    ...Object.values(homeDoubanRequests),
    ...homeCategoryLinks.map(([, href]) => href),
  ];
  for (const url of urls) {
    const params = new URLSearchParams(url.split('?')[1]);
    const type = params.get('type') ?? '';
    expect(doubanTags[type]).toContain(params.get('tag'));
  }
});
