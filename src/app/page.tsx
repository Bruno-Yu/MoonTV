'use client';

import { ChevronRight, Clock3, Play, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';

import { apiFetch } from '@/lib/api-token';
import {
  clearAllFavorites,
  clearAllPlayRecords,
  getAllFavorites,
  getAllPlayRecords,
} from '@/lib/db.client';
import {
  HomeFavoriteItem,
  HomePlayItem,
  toHomeFavoriteItems,
  toHomePlayItems,
} from '@/lib/home-data';
import { DoubanItem, DoubanResult } from '@/lib/types';

import PageLayout from '@/components/PageLayout';
import ScrollableRow from '@/components/ScrollableRow';
import { useSite } from '@/components/SiteProvider';
import { PosterArtwork } from '@/components/TextCover';
import VideoCard from '@/components/VideoCard';

type HomeTab = 'home' | 'favorites' | 'history';

const categoryLinks = [
  ['熱門電影', '/douban?type=movie&tag=熱門&title=熱門電影'],
  ['熱門劇集', '/douban?type=tv&tag=熱門&title=熱門劇集'],
  ['高分電影', '/douban?type=movie&tag=豆瓣高分&title=高分電影'],
  ['華語劇集', '/douban?type=tv&tag=華語&title=華語劇集'],
] as const;

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '尚未開始';
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分`
    : `${minutes} 分鐘`;
}

function PosterSkeletons() {
  return (
    <>
      {Array.from({ length: 7 }).map((_, index) => (
        <div key={index} className='w-28 min-w-28 sm:w-44 sm:min-w-44'>
          <div className='aspect-[2/3] animate-pulse bg-cinema-raised' />
          <div className='mt-3 h-3 w-3/4 animate-pulse bg-cinema-raised' />
        </div>
      ))}
    </>
  );
}

function SectionHeading({ title, href }: { title: string; href?: string }) {
  return (
    <div className='mb-4 flex items-end justify-between border-b border-cinema-line pb-3'>
      <h2 className='font-display text-3xl font-extrabold uppercase tracking-tight sm:text-4xl'>
        {title}
      </h2>
      {href && (
        <Link
          href={href}
          className='flex items-center gap-1 font-mono text-xs uppercase tracking-[0.18em] text-cinema-muted transition hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cinema-accent'
        >
          查看全部 <ChevronRight className='h-4 w-4' />
        </Link>
      )}
    </div>
  );
}

function LibraryGrid({
  items,
  kind,
  onClear,
}: {
  items: HomeFavoriteItem[] | HomePlayItem[];
  kind: 'favorites' | 'history';
  onClear: () => Promise<void>;
}) {
  return (
    <section className='mx-auto max-w-screen-2xl px-4 py-10 sm:px-8'>
      <div className='mb-8 flex items-end justify-between border-b border-cinema-line pb-4'>
        <div>
          <p className='font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
            Your library
          </p>
          <h1 className='font-display text-5xl font-black uppercase tracking-tight sm:text-7xl'>
            {kind === 'favorites' ? '我的收藏' : '觀看紀錄'}
          </h1>
        </div>
        {items.length > 0 && (
          <button
            onClick={onClear}
            className='border border-cinema-line px-4 py-2 font-mono text-xs uppercase tracking-widest text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cinema-accent'
          >
            清空
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div className='border border-dashed border-cinema-line px-6 py-20 text-center'>
          <p className='font-display text-3xl font-bold'>
            {kind === 'favorites' ? '收藏還是空的' : '還沒有觀看紀錄'}
          </p>
          <p className='mt-2 text-sm text-cinema-muted'>
            {kind === 'favorites'
              ? '找到喜歡的作品後，按下愛心就會出現在這裡。'
              : '開始播放影片後，進度會保存在這裡。'}
          </p>
          <Link
            href='/search'
            className='mt-6 inline-flex bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
          >
            搜尋影片
          </Link>
        </div>
      ) : (
        <div className='grid grid-cols-3 gap-x-3 gap-y-12 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-6 xl:grid-cols-7'>
          {items.map((item) => (
            <VideoCard
              key={item.key}
              id={item.id}
              source={item.source}
              title={item.title}
              poster={item.cover}
              episodes={item.total_episodes}
              source_name={item.source_name}
              progress={'progress' in item ? item.progress : undefined}
              currentEpisode={
                'currentEpisode' in item ? item.currentEpisode : item.index
              }
              year={item.year}
              from={kind === 'favorites' ? 'favorite' : 'playrecord'}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function HomeClient() {
  const params = useSearchParams();
  const requestedTab = params.get('tab');
  const activeTab: HomeTab =
    requestedTab === 'favorites' || requestedTab === 'history'
      ? requestedTab
      : 'home';
  const [hotMovies, setHotMovies] = useState<DoubanItem[]>([]);
  const [hotTvShows, setHotTvShows] = useState<DoubanItem[]>([]);
  const [playItems, setPlayItems] = useState<HomePlayItem[]>([]);
  const [favoriteItems, setFavoriteItems] = useState<HomeFavoriteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const { announcement } = useSite();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [moviesResponse, tvResponse, favorites, records] =
          await Promise.all([
            apiFetch('/api/douban?type=movie&tag=熱門'),
            apiFetch('/api/douban?type=tv&tag=熱門'),
            getAllFavorites(),
            getAllPlayRecords(),
          ]);
        if (cancelled) return;
        if (moviesResponse.ok) {
          const data = (await moviesResponse.json()) as DoubanResult;
          setHotMovies(data.list ?? []);
        }
        if (tvResponse.ok) {
          const data = (await tvResponse.json()) as DoubanResult;
          setHotTvShows(data.list ?? []);
        }
        setPlayItems(toHomePlayItems(records));
        setFavoriteItems(toHomeFavoriteItems(favorites, records));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!announcement) return;
    setShowAnnouncement(
      localStorage.getItem('hasSeenAnnouncement') !== announcement
    );
  }, [announcement]);

  const hero = playItems[0];
  const heroHref = useMemo(() => {
    if (!hero) return '#';
    const query = new URLSearchParams({
      source: hero.source,
      id: hero.id,
      title: hero.title,
      year: hero.year,
      index: String(hero.index),
    });
    return `/play?${query.toString()}`;
  }, [hero]);

  if (activeTab === 'favorites') {
    return (
      <PageLayout activePath='/?tab=favorites'>
        <LibraryGrid
          items={favoriteItems}
          kind='favorites'
          onClear={async () => {
            await clearAllFavorites();
            setFavoriteItems([]);
          }}
        />
      </PageLayout>
    );
  }
  if (activeTab === 'history') {
    return (
      <PageLayout activePath='/?tab=history'>
        <LibraryGrid
          items={playItems}
          kind='history'
          onClear={async () => {
            await clearAllPlayRecords();
            setPlayItems([]);
          }}
        />
      </PageLayout>
    );
  }

  return (
    <PageLayout activePath='/'>
      {showAnnouncement && announcement && (
        <aside className='border-b border-cinema-accent/30 bg-cinema-accent/10 px-4 py-3 text-sm text-cinema-text'>
          <div className='mx-auto flex max-w-screen-2xl items-start justify-between gap-4'>
            <p>{announcement}</p>
            <button
              aria-label='關閉公告'
              onClick={() => {
                localStorage.setItem('hasSeenAnnouncement', announcement);
                setShowAnnouncement(false);
              }}
              className='shrink-0 text-cinema-muted hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
            >
              <X className='h-5 w-5' />
            </button>
          </div>
        </aside>
      )}

      {hero && (
        <section className='relative min-h-[440px] overflow-hidden border-b border-cinema-line sm:min-h-[560px]'>
          <div className='absolute inset-0 opacity-55'>
            <PosterArtwork
              src={hero.cover}
              title={hero.title}
              year={hero.year}
              priority
              sizes='100vw'
              className='object-[center_28%] sm:object-[center_35%]'
            />
          </div>
          <div className='absolute inset-0 bg-gradient-to-r from-cinema-bg via-cinema-bg/80 to-transparent' />
          <div className='absolute inset-0 bg-gradient-to-t from-cinema-bg via-transparent to-black/30' />
          <div className='relative mx-auto flex min-h-[440px] max-w-screen-2xl items-end px-5 pb-12 pt-24 sm:min-h-[560px] sm:px-8 sm:pb-16'>
            <div className='max-w-3xl'>
              <p className='mb-3 font-mono text-xs uppercase tracking-[0.24em] text-cinema-accent'>
                Continue watching · 第 {hero.index} 集
              </p>
              <h1 className='font-display text-5xl font-black uppercase leading-[0.9] tracking-[-0.03em] text-white sm:text-8xl'>
                {hero.title}
              </h1>
              <div className='mt-5 flex flex-wrap gap-x-4 gap-y-2 font-mono text-xs uppercase tracking-wider text-cinema-muted'>
                {hero.year && <span>{hero.year}</span>}
                {hero.source_name && <span>{hero.source_name}</span>}
                <span>{hero.total_episodes} 集</span>
                <span>{formatTime(hero.play_time)}已觀看</span>
              </div>
              <Link
                href={heroHref}
                className='mt-7 inline-flex items-center gap-3 bg-cinema-accent px-6 py-3 font-mono text-xs font-bold uppercase tracking-[0.16em] text-black transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
              >
                <Play className='h-4 w-4 fill-current' /> 繼續播放
              </Link>
              <div
                className='mt-7 h-1 max-w-lg bg-white/20'
                aria-label={`播放進度 ${Math.round(hero.progress)}%`}
              >
                <div
                  className='h-full bg-cinema-accent'
                  style={{ width: `${hero.progress}%` }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      <div className='mx-auto max-w-screen-2xl px-4 py-8 sm:px-8 sm:py-12'>
        <nav
          aria-label='內容分類'
          className='mb-12 flex gap-2 overflow-x-auto pb-2'
        >
          {categoryLinks.map(([label, href]) => (
            <Link
              key={label}
              href={href}
              className='whitespace-nowrap border border-cinema-line px-4 py-2 font-mono text-[11px] uppercase tracking-widest text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cinema-accent'
            >
              {label}
            </Link>
          ))}
        </nav>

        {playItems.length > 0 && (
          <section className='mb-16'>
            <SectionHeading title='繼續觀看' href='/?tab=history' />
            <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
              {playItems.slice(0, 6).map((item) => (
                <Link
                  key={item.key}
                  href={`/play?source=${encodeURIComponent(
                    item.source
                  )}&id=${encodeURIComponent(
                    item.id
                  )}&title=${encodeURIComponent(
                    item.title
                  )}&year=${encodeURIComponent(item.year)}&index=${item.index}`}
                  className='group grid grid-cols-[132px_1fr] overflow-hidden border border-cinema-line bg-cinema-surface transition hover:border-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-cinema-accent'
                >
                  <div className='relative aspect-video h-full min-h-24 overflow-hidden'>
                    <PosterArtwork
                      src={item.cover}
                      title={item.title}
                      year={item.year}
                      sizes='132px'
                    />
                  </div>
                  <div className='flex min-w-0 flex-col justify-center p-4'>
                    <h3 className='truncate font-bold text-cinema-text'>
                      {item.title}
                    </h3>
                    <p className='mt-1 font-mono text-[10px] uppercase tracking-wider text-cinema-muted'>
                      第 {item.index} 集 · {Math.round(item.progress)}%
                    </p>
                    <div className='mt-3 h-1 bg-cinema-line'>
                      <div
                        className='h-full bg-cinema-accent'
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {favoriteItems.length > 0 && (
          <section className='mb-16'>
            <SectionHeading title='我的收藏' href='/?tab=favorites' />
            <ScrollableRow>
              {favoriteItems.slice(0, 10).map((item) => (
                <div
                  key={item.key}
                  className='w-28 min-w-28 sm:w-44 sm:min-w-44'
                >
                  <VideoCard
                    id={item.id}
                    source={item.source}
                    title={item.title}
                    poster={item.cover}
                    episodes={item.total_episodes}
                    source_name={item.source_name}
                    currentEpisode={item.currentEpisode}
                    year={item.year}
                    from='favorite'
                  />
                </div>
              ))}
            </ScrollableRow>
          </section>
        )}

        <section className='mb-16'>
          <SectionHeading
            title='熱門劇集'
            href='/douban?type=tv&tag=熱門&title=熱門劇集'
          />
          <ScrollableRow>
            {loading ? (
              <PosterSkeletons />
            ) : (
              hotTvShows.map((show, index) => (
                <div
                  key={show.id}
                  className='relative w-28 min-w-28 sm:w-44 sm:min-w-44'
                >
                  <span className='absolute -left-2 -top-5 z-20 font-display text-6xl font-black text-cinema-accent [text-shadow:2px_2px_0_#08080a]'>
                    {index + 1}
                  </span>
                  <VideoCard
                    from='douban'
                    title={show.title}
                    poster={show.poster}
                    douban_id={show.id}
                    rate={show.rate}
                  />
                </div>
              ))
            )}
          </ScrollableRow>
        </section>

        <section className='mb-8'>
          <SectionHeading
            title='熱門電影'
            href='/douban?type=movie&tag=熱門&title=熱門電影'
          />
          <ScrollableRow>
            {loading ? (
              <PosterSkeletons />
            ) : (
              hotMovies.map((movie) => (
                <div
                  key={movie.id}
                  className='w-28 min-w-28 sm:w-44 sm:min-w-44'
                >
                  <VideoCard
                    from='douban'
                    title={movie.title}
                    poster={movie.poster}
                    douban_id={movie.id}
                    rate={movie.rate}
                  />
                </div>
              ))
            )}
          </ScrollableRow>
        </section>

        {!hero &&
          !loading &&
          hotMovies.length === 0 &&
          hotTvShows.length === 0 && (
            <div className='border border-dashed border-cinema-line py-16 text-center text-cinema-muted'>
              <Clock3 className='mx-auto mb-3 h-6 w-6 text-cinema-accent' />
              暫時無法載入熱門內容，仍可直接搜尋影片。
            </div>
          )}
      </div>
    </PageLayout>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div className='min-h-screen bg-cinema-bg' />}>
      <HomeClient />
    </Suspense>
  );
}
