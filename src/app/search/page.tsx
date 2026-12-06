'use client';

import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';

import { apiFetch } from '@/lib/api-token';
import {
  addSearchHistory,
  clearSearchHistory,
  deleteSearchHistory,
  getSearchHistory,
} from '@/lib/db.client';
import {
  aggregateSearchResults,
  getCategoryCounts,
  paginate,
  resultCategory,
} from '@/lib/search-view';
import { SearchResult } from '@/lib/types';

import PageLayout from '@/components/PageLayout';
import VideoCard from '@/components/VideoCard';

import { normalizeSearchQuery } from './zh-converter';

const PAGE_SIZE = 12;

function SearchPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.get('q')?.trim() ?? '';
  const [input, setInput] = useState(query);
  const [history, setHistory] = useState<string[]>([]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(Boolean(query));
  const [viewMode, setViewMode] = useState<'agg' | 'all'>('agg');
  const [category, setCategory] = useState('全部');
  const [page, setPage] = useState(1);

  useEffect(() => {
    void getSearchHistory().then(setHistory);
    if (!query) document.getElementById('searchInput')?.focus();
    // The initial history load should not repeat for every query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setInput(query);
    setPage(1);
    setCategory('全部');
    if (!query) {
      setHasSearched(false);
      setResults([]);
      return;
    }

    let cancelled = false;
    setHasSearched(true);
    setIsLoading(true);
    void (async () => {
      try {
        const response = await apiFetch(
          `/api/search?q=${encodeURIComponent(query)}`
        );
        const data = response.ok
          ? ((await response.json()) as { results?: SearchResult[] })
          : { results: [] };
        if (!cancelled) setResults(data.results ?? []);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    void addSearchHistory(query).then(async () => {
      if (!cancelled) setHistory(await getSearchHistory());
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const groups = useMemo(
    () => aggregateSearchResults(results, query),
    [results, query]
  );
  const counts = useMemo(() => getCategoryCounts(groups), [groups]);
  const categories = useMemo(
    () => ['全部', ...Object.keys(counts).sort((a, b) => a.localeCompare(b))],
    [counts]
  );
  const filteredGroups = useMemo(
    () =>
      category === '全部'
        ? groups
        : groups.filter((group) => group.category === category),
    [groups, category]
  );
  const filteredResults = useMemo(
    () =>
      category === '全部'
        ? results
        : results.filter((item) => resultCategory(item) === category),
    [results, category]
  );
  const groupPagination = useMemo(
    () => paginate(filteredGroups, page, PAGE_SIZE),
    [filteredGroups, page]
  );
  const resultPagination = useMemo(
    () => paginate(filteredResults, page, PAGE_SIZE),
    [filteredResults, page]
  );
  const pagination =
    viewMode === 'agg'
      ? {
          page: groupPagination.page,
          totalPages: groupPagination.totalPages,
          totalItems: groupPagination.totalItems,
        }
      : {
          page: resultPagination.page,
          totalPages: resultPagination.totalPages,
          totalItems: resultPagination.totalItems,
        };

  useEffect(() => {
    if (pagination.page !== page) setPage(pagination.page);
  }, [pagination.page, page]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = normalizeSearchQuery(input);
    if (!normalized) return;
    router.push(`/search?q=${encodeURIComponent(normalized)}`);
  };

  return (
    <PageLayout activePath='/search'>
      <div className='mx-auto min-h-[calc(100vh-72px)] max-w-screen-2xl px-4 py-10 sm:px-8 sm:py-16'>
        <header className='mb-12 border-b border-cinema-line pb-10'>
          <p className='font-mono text-[10px] uppercase tracking-[0.28em] text-cinema-accent'>
            Find your next story
          </p>
          <h1 className='mt-2 font-display text-5xl font-black uppercase tracking-[-0.03em] sm:text-8xl'>
            搜尋片庫
          </h1>
          <form onSubmit={submitSearch} className='mt-8 flex max-w-4xl'>
            <label htmlFor='searchInput' className='sr-only'>
              搜尋電影或劇集
            </label>
            <div className='relative min-w-0 flex-1'>
              <Search className='absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-cinema-muted' />
              <input
                id='searchInput'
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder='輸入電影、劇集名稱'
                className='h-14 w-full border border-cinema-line bg-cinema-surface py-3 pl-12 pr-4 text-base text-cinema-text placeholder:text-cinema-muted focus:border-cinema-accent focus:outline-none sm:h-16 sm:text-xl'
              />
            </div>
            <button
              type='submit'
              className='h-14 bg-cinema-accent px-5 font-mono text-xs font-bold uppercase tracking-[0.16em] text-black transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:h-16 sm:px-8'
            >
              搜尋
            </button>
          </form>
        </header>

        {isLoading ? (
          <div className='flex min-h-64 flex-col items-center justify-center border border-cinema-line bg-cinema-surface'>
            <div className='h-8 w-8 animate-spin border-2 border-cinema-line border-t-cinema-accent' />
            <p className='mt-5 font-mono text-xs uppercase tracking-widest text-cinema-muted'>
              正在搜尋所有可用來源…
            </p>
          </div>
        ) : hasSearched ? (
          <section>
            <div className='mb-7 flex flex-col gap-5 border-b border-cinema-line pb-5 lg:flex-row lg:items-end lg:justify-between'>
              <div>
                <p className='font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                  {viewMode === 'agg' ? groups.length : results.length} 個結果
                </p>
                <h2 className='font-display text-4xl font-bold sm:text-5xl'>
                  「{query}」
                </h2>
              </div>
              {results.length > 0 && (
                <div className='flex gap-2' aria-label='結果顯示方式'>
                  {(['agg', 'all'] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => {
                        setViewMode(mode);
                        setPage(1);
                      }}
                      aria-pressed={viewMode === mode}
                      className={`border px-4 py-2 font-mono text-[10px] uppercase tracking-widest transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent ${
                        viewMode === mode
                          ? 'border-cinema-accent bg-cinema-accent text-black'
                          : 'border-cinema-line text-cinema-muted hover:text-cinema-text'
                      }`}
                    >
                      {mode === 'agg' ? '依作品聚合' : '所有來源'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {results.length > 0 && (
              <div
                className='mb-8 flex gap-2 overflow-x-auto pb-2'
                aria-label='內容類型'
              >
                {categories.map((item) => (
                  <button
                    key={item}
                    onClick={() => {
                      setCategory(item);
                      setPage(1);
                    }}
                    aria-pressed={category === item}
                    className={`whitespace-nowrap border px-4 py-2 font-mono text-[10px] uppercase tracking-wider focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent ${
                      category === item
                        ? 'border-cinema-accent text-cinema-accent'
                        : 'border-cinema-line text-cinema-muted'
                    }`}
                  >
                    {item} {item === '全部' ? groups.length : counts[item]}
                  </button>
                ))}
              </div>
            )}

            {pagination.totalItems === 0 ? (
              <div className='border border-dashed border-cinema-line px-6 py-20 text-center'>
                <Search className='mx-auto h-7 w-7 text-cinema-accent' />
                <h3 className='mt-5 font-display text-4xl font-bold'>
                  沒有找到「{query}」
                </h3>
                <p className='mx-auto mt-3 max-w-xl text-sm leading-7 text-cinema-muted'>
                  請檢查片名、改用較短的關鍵字，或嘗試繁簡體名稱。搜尋結果只會顯示來源實際回傳的作品。
                </p>
              </div>
            ) : (
              <>
                <div className='grid grid-cols-3 gap-x-3 gap-y-12 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-6 xl:grid-cols-7'>
                  {viewMode === 'agg'
                    ? groupPagination.items.map((typedGroup) => {
                        return (
                          <div key={typedGroup.key} className='min-w-0'>
                            <VideoCard from='search' items={typedGroup.items} />
                            <div className='mt-2 flex min-h-5 flex-wrap gap-1'>
                              {typedGroup.sourceNames
                                .slice(0, 2)
                                .map((name) => (
                                  <span
                                    key={name}
                                    className='border border-cinema-line px-1.5 py-0.5 font-mono text-[8px] uppercase text-cinema-muted'
                                  >
                                    {name}
                                  </span>
                                ))}
                              {typedGroup.sourceNames.length > 2 && (
                                <span className='border border-cinema-line px-1.5 py-0.5 font-mono text-[8px] text-cinema-muted'>
                                  +{typedGroup.sourceNames.length - 2}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    : resultPagination.items.map((typedItem) => {
                        return (
                          <div
                            key={`${typedItem.source}-${typedItem.id}`}
                            className='min-w-0'
                          >
                            <VideoCard
                              id={typedItem.id}
                              title={typedItem.title}
                              poster={typedItem.poster}
                              episodes={typedItem.episodes.length}
                              source={typedItem.source}
                              source_name={typedItem.source_name}
                              year={typedItem.year}
                              douban_id={typedItem.douban_id?.toString()}
                              from='search'
                            />
                            {typedItem.source_name && (
                              <span className='mt-2 inline-block border border-cinema-line px-1.5 py-0.5 font-mono text-[8px] uppercase text-cinema-muted'>
                                {typedItem.source_name}
                              </span>
                            )}
                          </div>
                        );
                      })}
                </div>

                {pagination.totalPages > 1 && (
                  <nav
                    aria-label='搜尋結果分頁'
                    className='mt-16 flex items-center justify-center gap-2'
                  >
                    <button
                      aria-label='上一頁'
                      disabled={pagination.page === 1}
                      onClick={() => setPage((current) => current - 1)}
                      className='border border-cinema-line p-3 text-cinema-text disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
                    >
                      <ChevronLeft className='h-4 w-4' />
                    </button>
                    {Array.from(
                      { length: pagination.totalPages },
                      (_, index) => index + 1
                    ).map((pageNumber) => (
                      <button
                        key={pageNumber}
                        onClick={() => setPage(pageNumber)}
                        aria-current={
                          pageNumber === pagination.page ? 'page' : undefined
                        }
                        className={`h-10 min-w-10 border px-3 font-mono text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent ${
                          pageNumber === pagination.page
                            ? 'border-cinema-accent bg-cinema-accent text-black'
                            : 'border-cinema-line text-cinema-muted'
                        }`}
                      >
                        {pageNumber}
                      </button>
                    ))}
                    <button
                      aria-label='下一頁'
                      disabled={pagination.page === pagination.totalPages}
                      onClick={() => setPage((current) => current + 1)}
                      className='border border-cinema-line p-3 text-cinema-text disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
                    >
                      <ChevronRight className='h-4 w-4' />
                    </button>
                  </nav>
                )}
              </>
            )}
          </section>
        ) : history.length > 0 ? (
          <section className='max-w-4xl'>
            <div className='mb-5 flex items-center justify-between border-b border-cinema-line pb-3'>
              <h2 className='font-display text-3xl font-bold'>搜尋紀錄</h2>
              <button
                onClick={async () => {
                  await clearSearchHistory();
                  setHistory([]);
                }}
                className='font-mono text-[10px] uppercase tracking-widest text-cinema-muted hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
              >
                清空
              </button>
            </div>
            <div className='flex flex-wrap gap-2'>
              {history.map((item) => (
                <div
                  key={item}
                  className='group flex border border-cinema-line'
                >
                  <button
                    onClick={() =>
                      router.push(`/search?q=${encodeURIComponent(item)}`)
                    }
                    className='px-4 py-2 text-sm text-cinema-muted transition hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
                  >
                    {item}
                  </button>
                  <button
                    aria-label={`刪除搜尋紀錄 ${item}`}
                    onClick={async () => {
                      await deleteSearchHistory(item);
                      setHistory(await getSearchHistory());
                    }}
                    className='border-l border-cinema-line px-2 text-cinema-muted hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
                  >
                    <X className='h-3 w-3' />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <p className='font-mono text-xs uppercase tracking-widest text-cinema-muted'>
            輸入片名開始搜尋
          </p>
        )}
      </div>
    </PageLayout>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className='min-h-screen bg-cinema-bg' />}>
      <SearchPageClient />
    </Suspense>
  );
}
