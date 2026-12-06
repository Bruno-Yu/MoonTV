import { apiFetch } from '@/lib/api-token';

export interface VideoDetail {
  id: string;
  title: string;
  poster: string;
  episodes: string[];
  source: string;
  source_name: string;
  class?: string;
  year: string;
  desc?: string;
  type_name?: string;
  douban_id?: number;
}

interface FetchVideoDetailOptions {
  source: string;
  id: string;
  fallbackTitle?: string;
  fallbackYear?: string;
}

interface DetailApiResponse {
  episodes?: unknown;
  videoInfo?: {
    id?: unknown;
    title?: unknown;
    cover?: unknown;
    source?: unknown;
    source_name?: unknown;
    remarks?: unknown;
    year?: unknown;
    desc?: unknown;
    type?: unknown;
  };
}

const stringValue = (value: unknown) =>
  typeof value === 'string' ? value : '';

/** Convert incomplete upstream detail payloads into a stable player shape. */
export function normalizeVideoDetail(
  data: DetailApiResponse | null | undefined,
  { source, id, fallbackTitle = '', fallbackYear = '' }: FetchVideoDetailOptions
): VideoDetail {
  const videoInfo = data?.videoInfo;
  const episodes = Array.isArray(data?.episodes)
    ? data.episodes.filter(
        (episode): episode is string => typeof episode === 'string'
      )
    : [];

  return {
    id: stringValue(videoInfo?.id) || id,
    title: stringValue(videoInfo?.title).trim() || fallbackTitle.trim(),
    poster: stringValue(videoInfo?.cover),
    episodes,
    source: stringValue(videoInfo?.source) || source,
    source_name: stringValue(videoInfo?.source_name),
    class: stringValue(videoInfo?.remarks),
    year: stringValue(videoInfo?.year) || fallbackYear,
    desc: stringValue(videoInfo?.desc),
    type_name: stringValue(videoInfo?.type),
  };
}

/**
 * 根据 source 与 id 获取视频详情。
 * 1. 若传入 fallbackTitle，则先调用 /api/search 搜索精确匹配。
 * 2. 若搜索未命中或未提供 fallbackTitle，则直接调用 /api/detail。
 */
export async function fetchVideoDetail({
  source,
  id,
  fallbackTitle = '',
  fallbackYear = '',
}: FetchVideoDetailOptions): Promise<VideoDetail> {
  // 优先通过搜索接口查找精确匹配
  if (fallbackTitle) {
    try {
      const searchResp = await apiFetch(
        `/api/search?q=${encodeURIComponent(fallbackTitle.trim())}`
      );
      if (searchResp.ok) {
        const searchData = await searchResp.json();
        const results = Array.isArray(searchData?.results)
          ? searchData.results
          : [];
        const exactMatch = results.find(
          (item: VideoDetail) =>
            item.source.toString() === source.toString() &&
            item.id.toString() === id.toString()
        );
        if (exactMatch) {
          return exactMatch as VideoDetail;
        }
      }
    } catch (error) {
      // do nothing
    }
  }

  // 调用 /api/detail 接口
  const response = await apiFetch(`/api/detail?source=${source}&id=${id}`);
  if (!response.ok) {
    throw new Error('获取详情失败');
  }
  const data = await response.json();

  return normalizeVideoDetail(data, {
    source,
    id,
    fallbackTitle,
    fallbackYear,
  });
}
