import { NextResponse } from 'next/server';

import { ensureConfigLoaded, getCacheTime } from '@/lib/config';
import {
  buildDoubanFilterUrl,
  mapDoubanFilterItems,
  parseLibraryFilter,
} from '@/lib/douban-filter';
import {
  fetchAlternativePosterUrl,
  isDoubanImageUrl,
} from '@/lib/image-helper';

export const runtime = 'edge';

// 片庫篩選：轉發白名單內的條件到豆瓣「選影視」API。
export async function GET(request: Request) {
  await ensureConfigLoaded();
  const filter = parseLibraryFilter(new URL(request.url).searchParams);
  if (!filter) {
    return NextResponse.json({ error: 'invalid filter' }, { status: 400 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(buildDoubanFilterUrl(filter), {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        // 豆瓣行動版 API 會檢查來源頁
        Referer: 'https://m.douban.com/movie/',
        Accept: 'application/json, text/plain, */*',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { items, total } = mapDoubanFilterItems(await res.json());

    // 豆瓣海報會擋外部引用，沿用首頁的替換方式。
    await Promise.all(
      items
        .filter((it) => it.poster && isDoubanImageUrl(it.poster))
        .map(async (it) => {
          try {
            const alt = await fetchAlternativePosterUrl(it.title);
            if (alt) it.poster = alt;
          } catch {
            // 換不到就用文字封面
          }
        })
    );

    return NextResponse.json(
      { items, total, start: filter.start },
      { headers: { 'Cache-Control': `public, max-age=${getCacheTime()}` } }
    );
  } catch (error) {
    return NextResponse.json(
      { error: 'douban filter failed', details: (error as Error).message },
      { status: 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
