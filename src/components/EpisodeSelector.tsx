import { ArrowDownUp, LoaderCircle, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { SearchResult } from '@/lib/types';
import { Zh } from '@/lib/zh-display';

import { PosterArtwork } from '@/components/TextCover';

interface EpisodeSelectorProps {
  totalEpisodes: number;
  episodesPerPage?: number;
  value?: number;
  onChange?: (episodeNumber: number) => void;
  onSourceChange?: (source: string, id: string, title: string) => void;
  currentSource?: string;
  currentId?: string;
  videoTitle?: string;
  videoYear?: string;
  availableSources?: SearchResult[];
  onSearchSources?: (query: string) => void;
  sourceSearchLoading?: boolean;
  sourceSearchError?: string | null;
}

const focusClasses =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cinema-accent';

const EpisodeSelector: React.FC<EpisodeSelectorProps> = ({
  totalEpisodes,
  episodesPerPage = 50,
  value = 1,
  onChange,
  onSourceChange,
  currentSource,
  currentId,
  videoTitle,
  availableSources = [],
  onSearchSources,
  sourceSearchLoading = false,
  sourceSearchError = null,
}) => {
  const router = useRouter();
  const pageCount = Math.max(1, Math.ceil(totalEpisodes / episodesPerPage));
  const [activeTab, setActiveTab] = useState<'episodes' | 'sources'>(
    totalEpisodes > 1 ? 'episodes' : 'sources'
  );
  const [currentPage, setCurrentPage] = useState(
    Math.floor((value - 1) / episodesPerPage)
  );
  const [descending, setDescending] = useState(false);
  const sourceSearchRequested = useRef(false);

  const pageRanges = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, index) => {
        const start = index * episodesPerPage + 1;
        const end = Math.min(start + episodesPerPage - 1, totalEpisodes);
        return { label: `${start}-${end}`, start, end };
      }),
    [episodesPerPage, pageCount, totalEpisodes]
  );

  const currentRange = pageRanges[currentPage] ?? pageRanges[0];
  const episodes = useMemo(() => {
    const values = Array.from(
      { length: Math.max(0, currentRange.end - currentRange.start + 1) },
      (_, index) => currentRange.start + index
    );
    return descending ? values.reverse() : values;
  }, [currentRange, descending]);

  const sortedSources = useMemo(
    () =>
      [...availableSources].sort((a, b) => {
        const aCurrent =
          a.source === currentSource && String(a.id) === String(currentId);
        const bCurrent =
          b.source === currentSource && String(b.id) === String(currentId);
        return Number(bCurrent) - Number(aCurrent);
      }),
    [availableSources, currentId, currentSource]
  );

  const searchSources = useCallback(() => {
    setActiveTab('sources');
    if (
      !sourceSearchRequested.current &&
      availableSources.length === 0 &&
      videoTitle &&
      onSearchSources
    ) {
      sourceSearchRequested.current = true;
      onSearchSources(videoTitle);
    }
  }, [availableSources.length, onSearchSources, videoTitle]);

  useEffect(() => {
    if (activeTab === 'sources') searchSources();
  }, [activeTab, searchSources]);

  return (
    <section className='flex h-full flex-col overflow-hidden border border-cinema-line bg-cinema-surface'>
      <div className='grid grid-cols-2 border-b border-cinema-line'>
        {totalEpisodes > 1 && (
          <button
            onClick={() => setActiveTab('episodes')}
            aria-pressed={activeTab === 'episodes'}
            className={`-mb-px border-b-2 border-r border-r-cinema-line px-4 py-4 font-mono text-[10px] uppercase tracking-[0.18em] ${focusClasses} ${
              activeTab === 'episodes'
                ? 'border-b-cinema-accent text-cinema-text'
                : 'border-b-transparent text-cinema-muted hover:text-cinema-text'
            }`}
          >
            選集
          </button>
        )}
        <button
          onClick={searchSources}
          aria-pressed={activeTab === 'sources'}
          className={`-mb-px border-b-2 px-4 py-4 font-mono text-[10px] uppercase tracking-[0.18em] ${focusClasses} ${
            totalEpisodes === 1 ? 'col-span-2' : ''
          } ${
            activeTab === 'sources'
              ? 'border-b-cinema-accent text-cinema-text'
              : 'border-b-transparent text-cinema-muted hover:text-cinema-text'
          }`}
        >
          播放來源
        </button>
      </div>

      {activeTab === 'episodes' && (
        <div className='flex min-h-0 flex-1 flex-col p-4'>
          <div className='mb-4 flex items-center gap-2 border-b border-cinema-line pb-3'>
            <div className='flex min-w-0 flex-1 gap-2 overflow-x-auto'>
              {pageRanges.map((range, index) => (
                <button
                  key={range.label}
                  onClick={() => setCurrentPage(index)}
                  aria-pressed={currentPage === index}
                  className={`shrink-0 border px-3 py-2 font-mono text-[9px] tracking-wider ${focusClasses} ${
                    currentPage === index
                      ? 'border-cinema-accent text-cinema-accent'
                      : 'border-cinema-line text-cinema-muted'
                  }`}
                >
                  {range.label}
                </button>
              ))}
            </div>
            <button
              aria-label={descending ? '改為正序' : '改為倒序'}
              onClick={() => setDescending((current) => !current)}
              className={`border border-cinema-line p-2 text-cinema-muted hover:border-cinema-accent hover:text-cinema-accent ${focusClasses}`}
            >
              <ArrowDownUp className='h-4 w-4' />
            </button>
          </div>
          <div className='grid min-h-0 flex-1 auto-rows-[42px] grid-cols-[repeat(auto-fill,minmax(42px,1fr))] gap-2 overflow-y-auto'>
            {episodes.map((episodeNumber) => (
              <button
                key={episodeNumber}
                onClick={() => onChange?.(episodeNumber - 1)}
                aria-current={episodeNumber === value ? 'true' : undefined}
                className={`border font-mono text-xs transition ${focusClasses} ${
                  episodeNumber === value
                    ? 'border-cinema-accent bg-cinema-accent font-bold text-black'
                    : 'border-cinema-line text-cinema-muted hover:border-cinema-accent hover:text-cinema-text'
                }`}
              >
                {episodeNumber}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'sources' && (
        <div className='flex min-h-0 flex-1 flex-col p-4'>
          {sourceSearchLoading && (
            <div className='flex flex-1 items-center justify-center text-cinema-muted'>
              <LoaderCircle className='mr-2 h-5 w-5 animate-spin text-cinema-accent' />
              <span className='font-mono text-[10px] uppercase tracking-widest'>
                搜尋可用來源…
              </span>
            </div>
          )}
          {sourceSearchError && (
            <div className='m-auto border border-cinema-line px-5 py-6 text-center text-sm text-cinema-muted'>
              {sourceSearchError}
            </div>
          )}
          {!sourceSearchLoading &&
            !sourceSearchError &&
            sortedSources.length === 0 && (
              <div className='m-auto text-center text-cinema-muted'>
                <Search className='mx-auto mb-3 h-5 w-5 text-cinema-accent' />
                <p className='text-sm'>沒有其他可用來源</p>
              </div>
            )}
          {!sourceSearchLoading &&
            !sourceSearchError &&
            sortedSources.length > 0 && (
              <div className='min-h-0 flex-1 space-y-2 overflow-y-auto'>
                {sortedSources.map((source) => {
                  const isCurrent =
                    source.source === currentSource &&
                    String(source.id) === String(currentId);
                  return (
                    <button
                      key={`${source.source}-${source.id}`}
                      disabled={isCurrent}
                      onClick={() =>
                        onSourceChange?.(source.source, source.id, source.title)
                      }
                      className={`grid w-full grid-cols-[44px_minmax(0,1fr)] gap-3 border p-2 text-left transition disabled:cursor-default ${focusClasses} ${
                        isCurrent
                          ? 'border-cinema-accent bg-cinema-accent/10'
                          : 'border-cinema-line hover:border-cinema-accent'
                      }`}
                    >
                      <span className='relative aspect-[2/3] overflow-hidden bg-cinema-raised'>
                        <PosterArtwork
                          src={source.poster}
                          title={source.title}
                          year={source.year}
                          sizes='44px'
                        />
                      </span>
                      <span className='min-w-0 self-center'>
                        <span className='block truncate text-sm font-semibold text-cinema-text'>
                          <Zh>{source.title}</Zh>
                        </span>
                        <span className='mt-1 flex flex-wrap gap-1 font-mono text-[9px] uppercase tracking-wider text-cinema-muted'>
                          {source.source_name && (
                            <span><Zh>{source.source_name}</Zh></span>
                          )}
                          {source.episodes.length > 1 && (
                            <span>· {source.episodes.length} 集</span>
                          )}
                          {isCurrent && (
                            <span className='text-cinema-accent'>· 播放中</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          <button
            onClick={() => {
              if (videoTitle) {
                router.push(`/search?q=${encodeURIComponent(videoTitle)}`);
              }
            }}
            className={`mt-3 border-t border-cinema-line pt-3 font-mono text-[9px] uppercase tracking-widest text-cinema-muted hover:text-cinema-accent ${focusClasses}`}
          >
            匹配不正確？前往搜尋
          </button>
        </div>
      )}
    </section>
  );
};

export default EpisodeSelector;
