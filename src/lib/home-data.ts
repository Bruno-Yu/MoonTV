import type { Favorite, PlayRecord } from '@/lib/db.client';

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
