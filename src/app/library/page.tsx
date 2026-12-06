'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { apiFetch } from '@/lib/api-token';
import {
  FilterOption,
  formatRatingCount,
  GENRE_OPTIONS,
  KIND_OPTIONS,
  LibraryItem,
  PAGE_SIZE,
  REGION_OPTIONS,
  SCORE_OPTIONS,
  SORT_OPTIONS,
  YEAR_OPTIONS,
} from '@/lib/douban-filter';

import DoubanCardSkeleton from '@/components/DoubanCardSkeleton';
import PageLayout from '@/components/PageLayout';
import { EmptyState } from '@/components/StatePanel';
import VideoCard from '@/components/VideoCard';

const ROWS: Array<{ key: string; label: string; options: FilterOption[] }> = [
  { key: 'kind', label: '分類', options: KIND_OPTIONS },
  { key: 'genre', label: '類型', options: GENRE_OPTIONS },
  { key: 'region', label: '地區', options: REGION_OPTIONS },
  { key: 'year', label: '年份', options: YEAR_OPTIONS },
  { key: 'score', label: '評分', options: SCORE_OPTIONS },
  { key: 'sort', label: '排序', options: SORT_OPTIONS },
];

const DEFAULTS: Record<string, string> = { kind: 'movie', sort: 'U' };

function LibraryClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = (key: string) => searchParams.get(key) ?? DEFAULTS[key] ?? '';
  const query = ROWS.map((r) => `${r.key}=${encodeURIComponent(current(r.key))}`).join('&');

  const filterRef = useRef<HTMLDivElement>(null);

  // 手機上每列篩選可以左右滑；選中的選項如果在畫面外，自動捲到看得見的位置。
  useEffect(() => {
    filterRef.current
      ?.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]')
      .forEach((btn) => {
        const row = btn.parentElement;
        if (!row) return;
        const left = btn.offsetLeft - row.offsetLeft;
        if (left < row.scrollLeft || left + btn.offsetWidth > row.scrollLeft + row.clientWidth) {
          row.scrollLeft = left - (row.clientWidth - btn.offsetWidth) / 2;
        }
      });
  }, [query]);

  const [items, setItems] = useState<LibraryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (start: number) => {
      const res = await apiFetch(`/api/library?${query}&start=${start}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as { items: LibraryItem[]; total: number };
    },
    [query]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    load(0)
      .then((d) => {
        if (!alive) return;
        setItems(d.items);
        setTotal(d.total);
      })
      .catch(() => alive && setError('片庫暫時載入失敗，請稍後再試。'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const d = await load(items.length);
      setItems((prev) => [...prev, ...d.items]);
      setTotal(d.total);
    } catch {
      setError('載入更多失敗，請稍後再試。');
    } finally {
      setLoadingMore(false);
    }
  };

  const select = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value === (DEFAULTS[key] ?? '')) next.delete(key);
    else next.set(key, value);
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, {
      scroll: false,
    });
  };

  const hasMore = items.length < total && items.length < 500;

  return (
    <PageLayout activePath='/library'>
      <div className='mx-auto max-w-screen-2xl px-4 py-8 sm:px-8 sm:py-12'>
        <p className='font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
          Library
        </p>
        <h1 className='mt-1 font-display text-4xl font-black tracking-tight sm:text-6xl'>
          片庫
        </h1>

        <div className='mt-8 space-y-3 border-y border-cinema-line py-5' ref={filterRef} role='group' aria-label='片庫篩選'>
          {ROWS.map((row) => (
            <div key={row.key} className='flex items-center gap-3'>
              <span className='w-10 shrink-0 font-mono text-[11px] text-cinema-muted'>
                {row.label}
              </span>
              <div className='flex gap-1.5 overflow-x-auto pb-1'>
                {row.options.map((opt) => {
                  const on = current(row.key) === opt.value;
                  return (
                    <button
                      key={opt.value || 'all'}
                      type='button'
                      aria-pressed={on}
                      onClick={() => select(row.key, opt.value)}
                      className={`whitespace-nowrap border px-3 py-1.5 text-xs transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent ${
                        on
                          ? 'border-cinema-accent bg-cinema-accent font-bold text-black'
                          : 'border-cinema-line text-cinema-muted hover:border-cinema-accent hover:text-cinema-accent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className='mt-10'>
          {error && !items.length ? (
            <EmptyState title='載入失敗' description={error} />
          ) : loading ? (
            <div className='grid grid-cols-3 gap-x-3 gap-y-10 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:gap-x-6'>
              {Array.from({ length: 12 }, (_, i) => (
                <DoubanCardSkeleton key={i} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState title='沒有符合條件的片子' description='試試放寬篩選條件。' />
          ) : (
            <>
              <div className='grid grid-cols-3 gap-x-3 gap-y-10 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:gap-x-6'>
                {items.map((item) => (
                  <div key={item.id} className='w-full'>
                    <VideoCard
                      from='douban'
                      title={item.title}
                      poster={item.poster}
                      douban_id={item.id}
                      rate={item.rate}
                    />
                    {item.ratingCount > 0 && (
                      <p className='mt-1 text-center font-mono text-[10px] text-cinema-muted'>
                        {item.year && `${item.year} · `}
                        {formatRatingCount(item.ratingCount)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {hasMore && (
                <div className='mt-12 flex justify-center'>
                  <button
                    type='button'
                    onClick={loadMore}
                    disabled={loadingMore}
                    className='border border-cinema-line px-6 py-2 text-sm text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-accent disabled:opacity-50'
                  >
                    {loadingMore ? '載入中…' : `載入更多（每次 ${PAGE_SIZE} 部）`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PageLayout>
  );
}

export default function LibraryPage() {
  return (
    <Suspense>
      <LibraryClient />
    </Suspense>
  );
}
