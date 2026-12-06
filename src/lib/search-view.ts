import { SearchResult } from '@/lib/types';

export interface SearchGroup {
  key: string;
  items: SearchResult[];
  primary: SearchResult;
  sourceNames: string[];
  category: string;
}

function contentKind(item: SearchResult) {
  return item.episodes.length === 1 ? 'movie' : 'series';
}

export function resultCategory(item: SearchResult) {
  return item.type_name?.trim() || item.class?.trim() || '其他';
}

export function aggregateSearchResults(
  results: SearchResult[],
  query: string
): SearchGroup[] {
  const groups = new Map<string, SearchResult[]>();
  for (const item of results) {
    const key = `${item.title.trim()}-${
      item.year?.trim() || 'unknown'
    }-${contentKind(item)}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const score = (title: string) => {
    const normalizedTitle = title.trim().toLocaleLowerCase();
    if (normalizedTitle === normalizedQuery) return 0;
    if (normalizedTitle.includes(normalizedQuery)) return 1;
    return 2;
  };

  return Array.from(groups, ([key, items]) => ({
    key,
    items,
    primary: items[0],
    sourceNames: Array.from(
      new Set(items.map((item) => item.source_name).filter(Boolean))
    ),
    category: resultCategory(items[0]),
  })).sort((a, b) => {
    const scoreDifference = score(a.primary.title) - score(b.primary.title);
    if (scoreDifference !== 0) return scoreDifference;
    const yearDifference = (b.primary.year || '').localeCompare(
      a.primary.year || ''
    );
    return yearDifference || a.primary.title.localeCompare(b.primary.title);
  });
}

export function getCategoryCounts(groups: SearchGroup[]) {
  return groups.reduce<Record<string, number>>(
    (counts, group) => ({
      ...counts,
      [group.category]: (counts[group.category] ?? 0) + 1,
    }),
    {}
  );
}

export function paginate<T>(
  items: T[],
  requestedPage: number,
  pageSize: number
) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    totalPages,
    totalItems: items.length,
  };
}
