/**
 * 片庫篩選：把畫面上的篩選條件轉成豆瓣「選影視」API 的查詢。
 *
 * 只接受白名單內的值，避免把任意字串轉發給豆瓣。畫面顯示繁體，
 * 送給豆瓣的值一律是簡體（value）。
 */

export type FilterKind = 'movie' | 'tv';

export interface FilterOption {
  label: string; // 畫面顯示（繁體）
  value: string; // 送給豆瓣（簡體），'' 代表不限
}

export const KIND_OPTIONS: Array<{ label: string; value: FilterKind }> = [
  { label: '電影', value: 'movie' },
  { label: '劇集', value: 'tv' },
];

export const GENRE_OPTIONS: FilterOption[] = [
  { label: '全部', value: '' },
  { label: '劇情', value: '剧情' },
  { label: '喜劇', value: '喜剧' },
  { label: '動作', value: '动作' },
  { label: '愛情', value: '爱情' },
  { label: '科幻', value: '科幻' },
  { label: '懸疑', value: '悬疑' },
  { label: '犯罪', value: '犯罪' },
  { label: '驚悚', value: '惊悚' },
  { label: '恐怖', value: '恐怖' },
  { label: '奇幻', value: '奇幻' },
  { label: '動畫', value: '动画' },
  { label: '紀錄片', value: '纪录片' },
  { label: '綜藝', value: '真人秀' },
];

export const REGION_OPTIONS: FilterOption[] = [
  { label: '全部', value: '' },
  { label: '華語', value: '华语' },
  { label: '歐美', value: '欧美' },
  { label: '韓國', value: '韩国' },
  { label: '日本', value: '日本' },
  { label: '中國大陸', value: '中国大陆' },
  { label: '台灣', value: '中国台湾' },
  { label: '香港', value: '中国香港' },
];

export const YEAR_OPTIONS: FilterOption[] = [
  { label: '全部', value: '' },
  { label: '2026', value: '2026' },
  { label: '2025', value: '2025' },
  { label: '2024', value: '2024' },
  { label: '2023', value: '2023' },
  { label: '2020 年代', value: '2020年代' },
  { label: '2010 年代', value: '2010年代' },
  { label: '2000 年代', value: '2000年代' },
  { label: '更早', value: '更早' },
];

export const SCORE_OPTIONS: FilterOption[] = [
  { label: '不限', value: '' },
  { label: '7 分以上', value: '7' },
  { label: '8 分以上', value: '8' },
  { label: '9 分以上', value: '9' },
];

export const SORT_OPTIONS: FilterOption[] = [
  { label: '近期熱門', value: 'U' },
  { label: '評分人數最多', value: 'T' },
  { label: '評分最高', value: 'S' },
  { label: '最新上映', value: 'R' },
];

export interface LibraryFilter {
  kind: FilterKind;
  genre: string;
  region: string;
  year: string;
  score: string;
  sort: string;
  start: number;
}

export const PAGE_SIZE = 24;

const allowed = (opts: FilterOption[], v: string | null) =>
  opts.some((o) => o.value === (v ?? '')) ? v ?? '' : null;

/** 驗證並正規化查詢參數；任何不在白名單的值都回傳 null（呼叫端回 400）。 */
export function parseLibraryFilter(
  params: URLSearchParams
): LibraryFilter | null {
  const kind = params.get('kind') ?? 'movie';
  if (kind !== 'movie' && kind !== 'tv') return null;
  const genre = allowed(GENRE_OPTIONS, params.get('genre'));
  const region = allowed(REGION_OPTIONS, params.get('region'));
  const year = allowed(YEAR_OPTIONS, params.get('year'));
  const score = allowed(SCORE_OPTIONS, params.get('score'));
  const sort = allowed(SORT_OPTIONS, params.get('sort') ?? 'U');
  const start = Number(params.get('start') ?? '0');
  if (
    genre === null ||
    region === null ||
    year === null ||
    score === null ||
    sort === null ||
    !Number.isInteger(start) ||
    start < 0 ||
    start > 1000
  ) {
    return null;
  }
  return { kind, genre, region, year, score, sort, start };
}

/** 組出豆瓣「選影視」API 網址。 */
export function buildDoubanFilterUrl(f: LibraryFilter): string {
  const categories: Record<string, string> = {};
  if (f.genre) categories['类型'] = f.genre;
  if (f.region) categories['地区'] = f.region;
  const q = new URLSearchParams({
    refresh: '0',
    start: String(f.start),
    count: String(PAGE_SIZE),
    selected_categories: JSON.stringify(categories),
    uncollect: 'false',
    score_range: `${f.score || '0'},10`,
    tags: [f.genre, f.region, f.year].filter(Boolean).join(','),
    sort: f.sort,
  });
  return `https://m.douban.com/rexxar/api/v2/${f.kind}/recommend?${q.toString()}`;
}

export interface LibraryItem {
  id: string;
  title: string;
  poster: string;
  rate: string;
  ratingCount: number;
  year: string;
}

interface RexxarItem {
  id?: string;
  title?: string;
  type?: string;
  year?: string;
  pic?: { normal?: string; large?: string };
  rating?: { value?: number; count?: number } | null;
}

/** 把豆瓣回應轉成卡片需要的欄位；只保留影片（排除廣告、片單等）。 */
export function mapDoubanFilterItems(data: unknown): {
  items: LibraryItem[];
  total: number;
} {
  const d = (data ?? {}) as { items?: RexxarItem[]; total?: number };
  const items = (d.items ?? [])
    .filter((x) => x.id && x.title && (x.type === 'movie' || x.type === 'tv'))
    .map((x) => ({
      id: String(x.id),
      title: String(x.title),
      poster: x.pic?.normal || x.pic?.large || '',
      rate: x.rating?.value ? x.rating.value.toFixed(1) : '',
      ratingCount: x.rating?.count ?? 0,
      year: x.year ?? '',
    }));
  return { items, total: typeof d.total === 'number' ? d.total : items.length };
}

/** 13,000 → 1.3 萬；用在卡片的「評分人數」。 */
export function formatRatingCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 萬人評分`;
  if (n > 0) return `${n} 人評分`;
  return '';
}
