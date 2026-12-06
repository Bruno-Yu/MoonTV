import type { Favorite, PlayRecord } from '@/lib/db.client';

// Douban only recognises its own Simplified Chinese tags; a Traditional tag
// such as 熱門 returns an empty list. Labels stay Traditional, tags do not.
export const homeDoubanRequests = {
  hotMovies: '/api/douban?type=movie&tag=热门',
  hotTv: '/api/douban?type=tv&tag=热门',
} as const;

export const homeCategoryLinks = [
  ['熱門電影', '/douban?type=movie&tag=热门&title=熱門電影'],
  ['熱門劇集', '/douban?type=tv&tag=热门&title=熱門劇集'],
  ['高分電影', '/douban?type=movie&tag=豆瓣高分&title=高分電影'],
  ['華語劇集', '/douban?type=tv&tag=国产剧&title=華語劇集'],
] as const;

export interface HomePlayItem extends PlayRecord {
  key: string;
  source: string;
  id: string;
  progress: number;
}

export interface HomeFavoriteItem extends Favorite {
  key: string;
  source: string;
  id: string;
  currentEpisode?: number;
}

function parseStorageKey(key: string) {
  const separator = key.indexOf('+');
  if (separator <= 0 || separator === key.length - 1) return null;
  return {
    source: key.slice(0, separator),
    id: key.slice(separator + 1),
  };
}

export function toHomePlayItems(
  records: Record<string, PlayRecord>
): HomePlayItem[] {
  return Object.entries(records)
    .flatMap(([key, record]) => {
      const identity = parseStorageKey(key);
      if (!identity) return [];
      const rawProgress =
        record.total_time > 0
          ? (record.play_time / record.total_time) * 100
          : 0;
      return [
        {
          ...record,
          ...identity,
          key,
          progress: Math.min(100, Math.max(0, rawProgress)),
        },
      ];
    })
    .sort((a, b) => b.save_time - a.save_time);
}

export function toHomeFavoriteItems(
  favorites: Record<string, Favorite>,
  records: Record<string, PlayRecord>
): HomeFavoriteItem[] {
  return Object.entries(favorites)
    .flatMap(([key, favorite]) => {
      const identity = parseStorageKey(key);
      if (!identity) return [];
      return [
        {
          ...favorite,
          ...identity,
          key,
          currentEpisode: records[key]?.index,
        },
      ];
    })
    .sort((a, b) => b.save_time - a.save_time);
}
