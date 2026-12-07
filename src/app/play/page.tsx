/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps, no-console, @next/next/no-img-element */

'use client';

import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  AlertTriangle,
  Heart,
  LoaderCircle,
  PanelRightClose,
  PictureInPicture2,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

import { apiFetch } from '@/lib/api-token';
import {
  deletePlayRecord,
  generateStorageKey,
  getAllPlayRecords,
  isFavorited,
  savePlayRecord,
  toggleFavorite,
} from '@/lib/db.client';
import {
  type VideoDetail,
  fetchVideoDetail,
} from '@/lib/fetchVideoDetail.client';
import { HLS_PLAYBACK_CONFIG } from '@/lib/hls-config';
import {
  bindMediaSession,
  isPictureInPictureSupported,
  updatePositionState,
} from '@/lib/media-session';
import {
  preloadEpisodeStart,
  shouldPreloadNextEpisode,
} from '@/lib/next-episode-preload';
import {
  type NativeProgress,
  buildNativePlayPayload,
  canPlayNative,
  persistNativeProgress,
  registerNativeProgressHandler,
  startNativePlayback,
} from '@/lib/tv-native-player';
import { SearchResult } from '@/lib/types';
import { useZhDisplay, Zh } from '@/lib/zh-display';

import CastButton from '@/components/CastButton';
import EpisodeSelector from '@/components/EpisodeSelector';
import PageLayout from '@/components/PageLayout';
import { PosterArtwork } from '@/components/TextCover';

// 扩展 HTMLVideoElement 类型以支持 hls 属性
declare global {
  interface HTMLVideoElement {
    hls?: any;
  }
}

function PlayPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // -----------------------------------------------------------------------------
  // 状态变量（State）
  // -----------------------------------------------------------------------------
  const [loading, setLoading] = useState(true);
  const [loadingStage, setLoadingStage] = useState<
    'searching' | 'fetching' | 'ready'
  >('searching');
  const [loadingMessage, setLoadingMessage] = useState('正在搜索播放源...');
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<VideoDetail | null>(null);

  // 收藏状态
  const [favorited, setFavorited] = useState(false);

  // 去广告开关（从 localStorage 继承，默认 true）
  const [blockAdEnabled, setBlockAdEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('enable_blockad');
      if (v !== null) return v === 'true';
    }
    return true;
  });

  // 视频基本信息
  const [videoTitle, setVideoTitle] = useState(searchParams.get('title') || '');
  const [videoYear, setVideoYear] = useState(searchParams.get('year') || '');
  const [videoCover, setVideoCover] = useState('');
  // 当前源和ID
  const [currentSource, setCurrentSource] = useState(
    searchParams.get('source') || ''
  );
  const [currentId, setCurrentId] = useState(searchParams.get('id') || '');
  // 集数相关
  const initialIndex = parseInt(searchParams.get('index') || '1') - 1; // 转换为0基数组索引
  const [currentEpisodeIndex, setCurrentEpisodeIndex] = useState(initialIndex);

  const currentSourceRef = useRef(currentSource);
  const currentIdRef = useRef(currentId);
  const videoTitleRef = useRef(videoTitle);
  const videoYearRef = useRef(videoYear);
  const detailRef = useRef<VideoDetail | null>(detail);
  const currentEpisodeIndexRef = useRef(currentEpisodeIndex);

  // 同步最新值到 refs
  useEffect(() => {
    currentSourceRef.current = currentSource;
    currentIdRef.current = currentId;
    detailRef.current = detail;
    currentEpisodeIndexRef.current = currentEpisodeIndex;
    videoTitleRef.current = videoTitle;
    videoYearRef.current = videoYear;
  }, [
    currentSource,
    currentId,
    detail,
    currentEpisodeIndex,
    videoTitle,
    videoYear,
  ]);

  // 视频播放地址
  const [videoUrl, setVideoUrl] = useState('');

  // 总集数
  const totalEpisodes = detail?.episodes?.length || 0;

  // 用于记录是否需要在播放器 ready 后跳转到指定进度
  const resumeTimeRef = useRef<number | null>(null);
  // 上次使用的音量，默认 0.7
  const lastVolumeRef = useRef<number>(0.7);

  // 换源相关状态
  const [availableSources, setAvailableSources] = useState<SearchResult[]>([]);
  const [sourceSearchLoading, setSourceSearchLoading] = useState(false);
  const [sourceSearchError, setSourceSearchError] = useState<string | null>(
    null
  );

  // 折叠状态（仅在 lg 及以上屏幕有效）
  const [isEpisodeSelectorCollapsed, setIsEpisodeSelectorCollapsed] =
    useState(false);

  // 播放进度保存相关
  const saveIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastSaveTimeRef = useRef<number>(0);

  const artPlayerRef = useRef<any>(null);
  const artRef = useRef<HTMLDivElement | null>(null);

  // 子母畫面：只在瀏覽器支援時顯示按鈕
  const [pipSupported, setPipSupported] = useState(false);

  // 下一集預載：記住已預載的網址，換集或離開時中止
  const preloadedUrlRef = useRef<string | null>(null);
  const preloadAbortRef = useRef<AbortController | null>(null);
  // Android TV app: playback is handed to the native player (see
  // src/lib/tv-native-player.ts). Outside the TV app none of this is used.
  const [nativeState, setNativeState] = useState<
    | { kind: 'idle' }
    | { kind: 'playing' }
    | { kind: 'returned'; positionSeconds: number }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });
  // Key (source|id|episode) of the last native launch, so syncing the episode
  // back from the native player does not launch it again.
  const nativeLaunchKeyRef = useRef<string | null>(null);
  const lastNativeProgressRef = useRef<NativeProgress | null>(null);
  // Set when the user chooses the web player after a native failure.
  const [useWebPlayer, setUseWebPlayer] = useState(false);

  // -----------------------------------------------------------------------------
  // 工具函数（Utils）
  // -----------------------------------------------------------------------------
  // 更新视频地址
  const updateVideoUrl = (
    detailData: VideoDetail | null,
    episodeIndex: number
  ) => {
    if (
      !detailData ||
      !detailData.episodes ||
      episodeIndex >= detailData.episodes.length
    ) {
      setVideoUrl('');
      return;
    }
    const newUrl = detailData?.episodes[episodeIndex] || '';
    if (newUrl !== videoUrl) {
      setVideoUrl(newUrl);
    }
  };

  const ensureVideoSource = (video: HTMLVideoElement | null, url: string) => {
    if (!video || !url) return;
    const sources = Array.from(video.getElementsByTagName('source'));
    const existed = sources.some((s) => s.src === url);
    if (!existed) {
      // 移除旧的 source，保持唯一
      sources.forEach((s) => s.remove());
      const sourceEl = document.createElement('source');
      sourceEl.src = url;
      video.appendChild(sourceEl);
    }

    // 始终允许远程播放（AirPlay / Cast）
    video.disableRemotePlayback = false;
    // 如果曾经有禁用属性，移除之
    if (video.hasAttribute('disableRemotePlayback')) {
      video.removeAttribute('disableRemotePlayback');
    }
  };

  // 去广告相关函数
  function filterAdsFromM3U8(m3u8Content: string): string {
    if (!m3u8Content) return '';

    // 按行分割M3U8内容
    const lines = m3u8Content.split('\n');
    const filteredLines = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // 只过滤#EXT-X-DISCONTINUITY标识
      if (!line.includes('#EXT-X-DISCONTINUITY')) {
        filteredLines.push(line);
      }
    }

    return filteredLines.join('\n');
  }

  class CustomHlsJsLoader extends Hls.DefaultConfig.loader {
    constructor(config: any) {
      super(config);
      const load = this.load.bind(this);
      this.load = function (context: any, config: any, callbacks: any) {
        // 拦截manifest和level请求
        if (
          (context as any).type === 'manifest' ||
          (context as any).type === 'level'
        ) {
          const onSuccess = callbacks.onSuccess;
          callbacks.onSuccess = function (
            response: any,
            stats: any,
            context: any
          ) {
            // 如果是m3u8文件，处理内容以移除广告分段
            if (response.data && typeof response.data === 'string') {
              // 过滤掉广告段 - 实现更精确的广告过滤逻辑
              response.data = filterAdsFromM3U8(response.data);
            }
            return onSuccess(response, stats, context, null);
          };
        }
        // 执行原始load方法
        load(context, config, callbacks);
      };
    }
  }

  // 当集数索引变化时自动更新视频地址
  useEffect(() => {
    updateVideoUrl(detail, currentEpisodeIndex);
  }, [detail, currentEpisodeIndex]);

  // 换集 / 换源 / 离开页面时，中止尚未完成的下一集预载
  useEffect(() => {
    return () => {
      preloadAbortRef.current?.abort();
      preloadAbortRef.current = null;
    };
  }, [detail, currentEpisodeIndex]);

  // 锁屏 / 通知栏的媒体控制（Media Session），文字转成繁体显示
  const zh = useZhDisplay();
  const sessionTitle = zh(videoTitle);
  const sessionSourceName = zh(detail?.source_name || '');
  useEffect(() => {
    if (!detail || typeof navigator === 'undefined') return;
    const ms = navigator.mediaSession;
    const hasPrev = currentEpisodeIndex > 0;
    const hasNext = currentEpisodeIndex < detail.episodes.length - 1;
    return bindMediaSession(
      ms,
      {
        title: sessionTitle,
        episodeIndex: currentEpisodeIndex,
        totalEpisodes: detail.episodes.length,
        poster: videoCover,
        sourceName: sessionSourceName,
      },
      {
        play: () => artPlayerRef.current?.play(),
        pause: () => artPlayerRef.current?.pause(),
        seekBy: (delta) => {
          const p = artPlayerRef.current;
          if (p) p.currentTime = Math.max(0, (p.currentTime || 0) + delta);
        },
        seekTo: (t) => {
          if (artPlayerRef.current) artPlayerRef.current.currentTime = t;
        },
        previousEpisode: hasPrev ? () => handlePreviousEpisode() : null,
        nextEpisode: hasNext ? () => handleNextEpisode() : null,
      }
    );
  }, [
    detail,
    currentEpisodeIndex,
    sessionTitle,
    sessionSourceName,
    videoCover,
  ]);

  const syncMediaSessionPosition = () => {
    const p = artPlayerRef.current;
    if (!p || typeof navigator === 'undefined') return;
    updatePositionState(navigator.mediaSession, {
      duration: p.duration,
      position: p.currentTime,
      playbackRate: p.playbackRate,
    });
  };

  // 接近片尾时预载下一集的播放列表与前几个分片
  const maybePreloadNextEpisode = () => {
    const p = artPlayerRef.current;
    const d = detailRef.current;
    if (!p || !d) return;
    const nextUrl = d.episodes[currentEpisodeIndexRef.current + 1];
    const conn = (navigator as any).connection;
    if (
      !shouldPreloadNextEpisode({
        currentTime: p.currentTime,
        duration: p.duration,
        hasNextEpisode: Boolean(nextUrl),
        alreadyPreloaded: preloadedUrlRef.current === nextUrl,
        saveData: Boolean(conn?.saveData),
      })
    ) {
      return;
    }
    preloadedUrlRef.current = nextUrl;
    preloadAbortRef.current?.abort();
    const controller = new AbortController();
    preloadAbortRef.current = controller;
    preloadEpisodeStart(nextUrl, { signal: controller.signal }).then((r) =>
      console.log('已预载下一集:', r)
    );
  };

  const togglePictureInPicture = () => {
    const p = artPlayerRef.current;
    if (p) p.pip = !p.pip;
  };

  // 确保初始状态与URL参数同步
  useEffect(() => {
    const urlSource = searchParams.get('source');
    const urlId = searchParams.get('id');

    if (urlSource && urlSource !== currentSource) {
      setCurrentSource(urlSource);
    }
    if (urlId && urlId !== currentId) {
      setCurrentId(urlId);
    }
  }, [searchParams, currentSource, currentId]);

  // 获取视频详情
  useEffect(() => {
    const fetchDetailAsync = async () => {
      if (!currentSource && !currentId && !videoTitle) {
        setError('缺少必要參數');
        setLoading(false);
        return;
      }

      if (!currentSource && !currentId) {
        // 只包含视频标题，搜索视频
        setLoading(true);
        setLoadingStage('searching');
        setLoadingMessage('🔍 正在搜索播放源...');

        const searchResults = await handleSearchSources(videoTitle);
        if (searchResults.length == 0) {
          setError('未找到匹配結果');
          setLoading(false);
          return;
        }
        setCurrentSource(searchResults[0].source);
        setCurrentId(searchResults[0].id);
        setVideoYear(searchResults[0].year);
        // 替换URL参数
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set('source', searchResults[0].source);
        newUrl.searchParams.set('id', searchResults[0].id);
        newUrl.searchParams.set('year', searchResults[0].year);
        newUrl.searchParams.delete('douban_id');
        window.history.replaceState({}, '', newUrl.toString());
        return;
      }

      const fetchDetail = async () => {
        try {
          setLoadingStage('fetching');
          setLoadingMessage('🎬 正在取得影片詳情...');

          const detailData = await fetchVideoDetail({
            source: currentSource,
            id: currentId,
            fallbackTitle: videoTitleRef.current.trim(),
            fallbackYear: videoYearRef.current,
          });

          // 更新状态保存详情
          setVideoTitle(detailData.title || videoTitleRef.current);
          setVideoCover(detailData.poster);
          setDetail(detailData);

          // 确保集数索引在有效范围内
          if (currentEpisodeIndex >= detailData.episodes.length) {
            setCurrentEpisodeIndex(0);
          }

          // 清理URL参数（移除index参数）
          if (searchParams.has('index')) {
            const newUrl = new URL(window.location.href);
            newUrl.searchParams.delete('index');
            newUrl.searchParams.delete('position');
            window.history.replaceState({}, '', newUrl.toString());
          }

          setLoadingStage('ready');
          setLoadingMessage('✨ 準備就緒，即將開始播放...');

          // 短暂延迟让用户看到完成状态
          setTimeout(() => {
            setLoading(false);
          }, 1000);
        } catch (err) {
          console.error('获取视频详情失败:', err);
          setError(err instanceof Error ? err.message : '取得影片詳情失敗');
          setLoading(false);
        }
      };

      fetchDetail();
    };

    fetchDetailAsync();
  }, [currentSource, currentId]);

  // 播放记录处理
  useEffect(() => {
    // 仅在初次挂载时检查播放记录
    const initFromHistory = async () => {
      if (!currentSource || !currentId) return;

      try {
        const allRecords = await getAllPlayRecords();
        const key = generateStorageKey(currentSource, currentId);
        const record = allRecords[key];

        // URL 参数
        const urlIndexParam = searchParams.get('index');
        const urlPositionParam = searchParams.get('position');

        // 当index参数存在时的处理逻辑
        if (urlIndexParam) {
          const urlIndex = parseInt(urlIndexParam, 10) - 1;
          let targetTime = 0; // 默认从0开始

          // 只有index参数和position参数都存在时才生效position
          if (urlPositionParam) {
            targetTime = parseInt(urlPositionParam, 10);
          } else if (record && urlIndex === record.index - 1) {
            // 如果有同集播放记录则跳转到播放记录处
            targetTime = record.play_time;
          }
          // 否则从0开始（targetTime已经是0）

          // 更新当前选集索引
          if (urlIndex !== currentEpisodeIndex) {
            setCurrentEpisodeIndex(urlIndex);
          }

          // 保存待恢复的播放进度，待播放器就绪后跳转
          resumeTimeRef.current = targetTime;
        } else if (record) {
          // 没有index参数但有播放记录时，使用原有逻辑
          const targetIndex = record.index - 1;
          const targetTime = record.play_time;

          // 更新当前选集索引
          if (targetIndex !== currentEpisodeIndex) {
            setCurrentEpisodeIndex(targetIndex);
          }

          // 保存待恢复的播放进度，待播放器就绪后跳转
          resumeTimeRef.current = targetTime;
        }
      } catch (err) {
        console.error('读取播放记录失败:', err);
      }
    };

    initFromHistory();
  }, []);

  // ---------------------------------------------------------------------------
  // 换源搜索与切换
  // ---------------------------------------------------------------------------
  // 处理换源搜索
  const handleSearchSources = async (
    query: string
  ): Promise<SearchResult[]> => {
    if (!query.trim()) {
      setAvailableSources([]);
      return [];
    }

    setSourceSearchLoading(true);
    setSourceSearchError(null);

    try {
      const response = await apiFetch(
        `/api/search?q=${encodeURIComponent(query.trim())}`
      );
      if (!response.ok) {
        throw new Error('搜尋失敗');
      }
      const data = await response.json();

      // 处理搜索结果：每个数据源只展示一个，优先展示与title同名的结果
      const processedResults: SearchResult[] = [];
      const sourceMap = new Map<string, SearchResult[]>();

      // 按数据源分组
      data.results?.forEach((result: SearchResult) => {
        if (!sourceMap.has(result.source)) {
          sourceMap.set(result.source, []);
        }
        const list = sourceMap.get(result.source);
        if (list) {
          list.push(result);
        }
      });

      // 为每个数据源选择最佳结果
      sourceMap.forEach((results) => {
        if (results.length === 0) return;

        // 只选择和当前视频标题完全匹配的结果，如果有年份，还需要年份完全匹配
        const exactMatchs = results.filter(
          (result) =>
            result.title.toLowerCase() ===
              videoTitleRef.current.toLowerCase() &&
            (videoYearRef.current
              ? result.year.toLowerCase() === videoYearRef.current.toLowerCase()
              : true) &&
            (detailRef.current
              ? (detailRef.current.episodes.length === 1 &&
                  result.episodes.length === 1) ||
                (detailRef.current.episodes.length > 1 &&
                  result.episodes.length > 1)
              : true)
        );
        if (exactMatchs.length > 0) {
          processedResults.push(...exactMatchs);
        }
      });

      setAvailableSources(processedResults);
      return processedResults;
    } catch (err) {
      setSourceSearchError(err instanceof Error ? err.message : '搜尋失敗');
      setAvailableSources([]);
      return [];
    } finally {
      setSourceSearchLoading(false);
    }
  };

  // 处理换源
  const handleSourceChange = async (
    newSource: string,
    newId: string,
    newTitle: string
  ) => {
    try {
      // 记录当前播放进度（仅在同一集数切换时恢复）
      const lastNative = lastNativeProgressRef.current;
      const currentPlayTime =
        artPlayerRef.current?.currentTime ||
        (lastNative && lastNative.episodeIndex === currentEpisodeIndex
          ? lastNative.positionSeconds
          : 0);
      console.log('换源前当前播放时间:', currentPlayTime);

      // 显示加载状态
      setError(null);

      // 清除前一个历史记录
      if (currentSourceRef.current && currentIdRef.current) {
        try {
          await deletePlayRecord(
            currentSourceRef.current,
            currentIdRef.current
          );
          console.log('已清除前一个播放记录');
        } catch (err) {
          console.error('清除播放记录失败:', err);
        }
      }

      // 获取新源的详情
      const newDetail = await fetchVideoDetail({
        source: newSource,
        id: newId,
        fallbackTitle: newTitle.trim(),
        fallbackYear: videoYearRef.current,
      });

      // 尝试跳转到当前正在播放的集数
      let targetIndex = currentEpisodeIndex;

      // 如果当前集数超出新源的范围，则跳转到第一集
      if (!newDetail.episodes || targetIndex >= newDetail.episodes.length) {
        targetIndex = 0;
      }

      // 如果仍然是同一集数且播放进度有效，则在播放器就绪后恢复到原始进度
      if (targetIndex === currentEpisodeIndex && currentPlayTime > 1) {
        resumeTimeRef.current = currentPlayTime;
      } else {
        // 否则从头开始播放，防止影响后续选集逻辑
        resumeTimeRef.current = 0;
      }

      // 更新URL参数（不刷新页面）
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('source', newSource);
      newUrl.searchParams.set('id', newId);
      window.history.replaceState({}, '', newUrl.toString());

      setVideoTitle(newDetail.title || newTitle);
      setVideoCover(newDetail.poster);
      setCurrentSource(newSource);
      setCurrentId(newId);
      setDetail(newDetail);
      setCurrentEpisodeIndex(targetIndex);
    } catch (err) {
      setError(err instanceof Error ? err.message : '換源失敗');
    }
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeyboardShortcuts);
    return () => {
      document.removeEventListener('keydown', handleKeyboardShortcuts);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 集数切换
  // ---------------------------------------------------------------------------
  // 处理集数切换
  const handleEpisodeChange = (episodeNumber: number) => {
    if (episodeNumber >= 0 && episodeNumber < totalEpisodes) {
      // 在更换集数前保存当前播放进度
      if (artPlayerRef.current && artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(episodeNumber);
    }
  };

  const handlePreviousEpisode = () => {
    const d = detailRef.current;
    const idx = currentEpisodeIndexRef.current;
    if (d && d.episodes && idx > 0) {
      if (artPlayerRef.current && !artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(idx - 1);
    }
  };

  const handleNextEpisode = () => {
    const d = detailRef.current;
    const idx = currentEpisodeIndexRef.current;
    if (d && d.episodes && idx < d.episodes.length - 1) {
      if (artPlayerRef.current && !artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(idx + 1);
    }
  };

  // ---------------------------------------------------------------------------
  // 键盘快捷键
  // ---------------------------------------------------------------------------
  // 处理全局快捷键
  const handleKeyboardShortcuts = (e: KeyboardEvent) => {
    // 忽略输入框中的按键事件
    if (
      (e.target as HTMLElement).tagName === 'INPUT' ||
      (e.target as HTMLElement).tagName === 'TEXTAREA'
    )
      return;

    // Alt + 左箭头 = 上一集
    if (e.altKey && e.key === 'ArrowLeft') {
      if (detailRef.current && currentEpisodeIndexRef.current > 0) {
        handlePreviousEpisode();
        e.preventDefault();
      }
    }

    // Alt + 右箭头 = 下一集
    if (e.altKey && e.key === 'ArrowRight') {
      const d = detailRef.current;
      const idx = currentEpisodeIndexRef.current;
      if (d && idx < d.episodes.length - 1) {
        handleNextEpisode();
        e.preventDefault();
      }
    }

    // 左箭头 = 快退
    if (!e.altKey && e.key === 'ArrowLeft') {
      if (artPlayerRef.current && artPlayerRef.current.currentTime > 5) {
        artPlayerRef.current.currentTime -= 10;
        e.preventDefault();
      }
    }

    // 右箭头 = 快进
    if (!e.altKey && e.key === 'ArrowRight') {
      if (
        artPlayerRef.current &&
        artPlayerRef.current.currentTime < artPlayerRef.current.duration - 5
      ) {
        artPlayerRef.current.currentTime += 10;
        e.preventDefault();
      }
    }

    // 上箭头 = 音量+
    if (e.key === 'ArrowUp') {
      if (artPlayerRef.current && artPlayerRef.current.volume < 1) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume + 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 下箭头 = 音量-
    if (e.key === 'ArrowDown') {
      if (artPlayerRef.current && artPlayerRef.current.volume > 0) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume - 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 空格 = 播放/暂停
    if (e.key === ' ') {
      if (artPlayerRef.current) {
        artPlayerRef.current.toggle();
        e.preventDefault();
      }
    }

    // f 键 = 切换全屏
    if (e.key === 'f' || e.key === 'F') {
      if (artPlayerRef.current) {
        artPlayerRef.current.fullscreen = !artPlayerRef.current.fullscreen;
        e.preventDefault();
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Android TV 原生播放器
  // ---------------------------------------------------------------------------
  const nativeKey = (source: string, id: string, index: number) =>
    `${source}|${id}|${index}`;

  // Open the native player; returns false when it could not be started.
  const launchNativePlayer = (episodeIndex: number, resumeSeconds: number) => {
    const d = detailRef.current;
    if (!d) return false;
    const payload = buildNativePlayPayload({
      source: currentSourceRef.current,
      id: currentIdRef.current,
      title: videoTitleRef.current,
      sourceName: d.source_name || '',
      year: d.year || videoYearRef.current,
      poster: d.poster || '',
      episodes: d.episodes,
      episodeIndex,
      resumeSeconds,
      base: window.location.href,
    });
    if (!payload) return false;
    nativeLaunchKeyRef.current = nativeKey(
      payload.source,
      payload.id,
      episodeIndex
    );
    if (!startNativePlayback(payload)) return false;
    setNativeState({ kind: 'playing' });
    return true;
  };

  // Progress from the native player: store it as a normal play record and
  // keep the page's episode in step with what the player is on.
  useEffect(() => {
    return registerNativeProgressHandler((progress) => {
      const d = detailRef.current;
      const ctx = {
        source: currentSourceRef.current,
        id: currentIdRef.current,
        title: videoTitleRef.current,
        sourceName: d?.source_name || '',
        year: d?.year || videoYearRef.current,
        cover: d?.poster || '',
        totalEpisodes: d?.episodes.length || 0,
      };
      if (progress.source !== ctx.source || progress.id !== ctx.id) return;

      persistNativeProgress(progress, ctx, savePlayRecord).catch((err) =>
        console.error('保存原生播放进度失败:', err)
      );
      lastNativeProgressRef.current = progress;

      if (
        progress.episodeIndex !== currentEpisodeIndexRef.current &&
        progress.episodeIndex < ctx.totalEpisodes
      ) {
        nativeLaunchKeyRef.current = nativeKey(
          ctx.source,
          ctx.id,
          progress.episodeIndex
        );
        setCurrentEpisodeIndex(progress.episodeIndex);
      }
      if (progress.reason === 'exit' || progress.reason === 'ended') {
        setNativeState({
          kind: 'returned',
          positionSeconds: progress.positionSeconds,
        });
      } else if (progress.reason === 'error') {
        setNativeState({
          kind: 'error',
          message: progress.error || '這個來源無法播放',
        });
      }
    });
  }, []);

  const resumeNativePlayer = () => {
    const last = lastNativeProgressRef.current;
    const idx = currentEpisodeIndexRef.current;
    const resume = last && last.episodeIndex === idx ? last.positionSeconds : 0;
    if (!launchNativePlayer(idx, resume)) {
      setNativeState({ kind: 'error', message: '無法開啟電視播放器' });
    }
  };

  // ---------------------------------------------------------------------------
  // 播放记录相关
  // ---------------------------------------------------------------------------
  // 保存播放进度
  const saveCurrentPlayProgress = async () => {
    if (
      !artPlayerRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current ||
      !videoTitleRef.current ||
      !detailRef.current?.source_name
    ) {
      return;
    }

    const player = artPlayerRef.current;
    const currentTime = player.currentTime || 0;
    const duration = player.duration || 0;

    // 如果播放时间太短（少于5秒）或者视频时长无效，不保存
    if (currentTime < 1 || !duration) {
      return;
    }

    try {
      await savePlayRecord(currentSourceRef.current, currentIdRef.current, {
        title: videoTitleRef.current,
        source_name: detailRef.current?.source_name || '',
        year: detailRef.current?.year || '',
        cover: detailRef.current?.poster || '',
        index: currentEpisodeIndexRef.current + 1, // 转换为1基索引
        total_episodes: detailRef.current?.episodes.length || 1,
        play_time: Math.floor(currentTime),
        total_time: Math.floor(duration),
        save_time: Date.now(),
      });

      lastSaveTimeRef.current = Date.now();
      console.log('播放进度已保存:', {
        title: videoTitleRef.current,
        episode: currentEpisodeIndexRef.current + 1,
        progress: `${Math.floor(currentTime)}/${Math.floor(duration)}`,
      });
    } catch (err) {
      console.error('保存播放进度失败:', err);
    }
  };

  useEffect(() => {
    // 页面即将卸载时保存播放进度
    const handleBeforeUnload = () => {
      saveCurrentPlayProgress();
    };

    // 页面可见性变化时保存播放进度
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentPlayProgress();
      }
    };

    // 添加事件监听器
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      // 清理事件监听器
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentEpisodeIndex, detail, artPlayerRef.current]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 收藏相关
  // ---------------------------------------------------------------------------
  // 每当 source 或 id 变化时检查收藏状态
  useEffect(() => {
    if (!currentSource || !currentId) return;
    (async () => {
      try {
        const fav = await isFavorited(currentSource, currentId);
        setFavorited(fav);
      } catch (err) {
        console.error('检查收藏状态失败:', err);
      }
    })();
  }, [currentSource, currentId]);

  // 切换收藏
  const handleToggleFavorite = async () => {
    if (
      !videoTitleRef.current ||
      !detailRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current
    )
      return;

    try {
      const newState = await toggleFavorite(
        currentSourceRef.current,
        currentIdRef.current,
        {
          title: videoTitleRef.current,
          source_name: detailRef.current?.source_name || '',
          year: detailRef.current?.year || '',
          cover: detailRef.current?.poster || '',
          total_episodes: detailRef.current?.episodes.length || 1,
          save_time: Date.now(),
        }
      );
      setFavorited(newState);
    } catch (err) {
      console.error('切换收藏失败:', err);
    }
  };

  useEffect(() => {
    if (
      !Artplayer ||
      !Hls ||
      !videoUrl ||
      loading ||
      currentEpisodeIndex === null ||
      !artRef.current
    ) {
      return;
    }

    // 确保选集索引有效
    if (
      !detail ||
      !detail.episodes ||
      currentEpisodeIndex >= detail.episodes.length ||
      currentEpisodeIndex < 0
    ) {
      setError(`選集索引無效，目前共 ${totalEpisodes} 集`);
      return;
    }

    if (!videoUrl) {
      setError('影片地址無效');
      return;
    }
    console.log(videoUrl);

    // Inside the Android TV app, hand the stream to the native player.
    if (!useWebPlayer && canPlayNative()) {
      const key = nativeKey(currentSource, currentId, currentEpisodeIndex);
      if (nativeLaunchKeyRef.current === key) return; // already handed off
      const resume = resumeTimeRef.current || 0;
      if (launchNativePlayer(currentEpisodeIndex, resume)) {
        resumeTimeRef.current = null;
        return;
      }
      // Could not start: fall through to the web player.
    }

    // 检测是否为WebKit浏览器
    const isWebkit =
      typeof window !== 'undefined' &&
      typeof (window as any).webkitConvertPointFromNodeToPage === 'function';

    // 非WebKit浏览器且播放器已存在，使用switch方法切换
    if (!isWebkit && artPlayerRef.current) {
      artPlayerRef.current.switch = videoUrl;
      artPlayerRef.current.title = `${videoTitle} - 第${
        currentEpisodeIndex + 1
      }集`;
      artPlayerRef.current.poster = videoCover;
      if (artPlayerRef.current?.video) {
        ensureVideoSource(
          artPlayerRef.current.video as HTMLVideoElement,
          videoUrl
        );
      }
      return;
    }

    // WebKit浏览器或首次创建：销毁之前的播放器实例并创建新的
    if (artPlayerRef.current) {
      if (artPlayerRef.current.video && artPlayerRef.current.video.hls) {
        artPlayerRef.current.video.hls.destroy();
      }
      // 销毁播放器实例
      artPlayerRef.current.destroy();
      artPlayerRef.current = null;
    }

    try {
      // 创建新的播放器实例
      Artplayer.PLAYBACK_RATE = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
      Artplayer.USE_RAF = true;

      artPlayerRef.current = new Artplayer({
        container: artRef.current,
        url: videoUrl,
        poster: videoCover,
        volume: 0.7,
        isLive: false,
        muted: false,
        autoplay: true,
        pip: isPictureInPictureSupported(document),
        autoSize: false,
        autoMini: false,
        screenshot: false,
        setting: true,
        loop: false,
        flip: false,
        playbackRate: true,
        aspectRatio: false,
        fullscreen: true,
        fullscreenWeb: true,
        subtitleOffset: false,
        miniProgressBar: false,
        mutex: true,
        playsInline: true,
        autoPlayback: false,
        airplay: true,
        theme: '#22c55e',
        lang: 'zh-cn',
        hotkey: false,
        fastForward: true,
        autoOrientation: true,
        lock: true,
        moreVideoAttr: {
          crossOrigin: 'anonymous',
        },
        // HLS 支持配置
        customType: {
          m3u8: function (video: HTMLVideoElement, url: string) {
            if (!Hls) {
              console.error('HLS.js 未加载');
              return;
            }

            if (video.hls) {
              video.hls.destroy();
            }
            const hls = new Hls({
              debug: false, // 关闭日志
              enableWorker: true, // WebWorker 解码，降低主线程压力

              /* 缓冲/内存相关：数值与理由见 src/lib/hls-config.ts */
              ...HLS_PLAYBACK_CONFIG,

              /* 自定义loader */
              loader: blockAdEnabled
                ? CustomHlsJsLoader
                : Hls.DefaultConfig.loader,
            });

            hls.loadSource(url);
            hls.attachMedia(video);
            video.hls = hls;

            ensureVideoSource(video, url);

            hls.on(Hls.Events.ERROR, function (event: any, data: any) {
              console.error('HLS Error:', event, data);
              if (data.fatal) {
                switch (data.type) {
                  case Hls.ErrorTypes.NETWORK_ERROR:
                    console.log('网络错误，尝试恢复...');
                    hls.startLoad();
                    break;
                  case Hls.ErrorTypes.MEDIA_ERROR:
                    console.log('媒体错误，尝试恢复...');
                    hls.recoverMediaError();
                    break;
                  default:
                    console.log('无法恢复的错误');
                    hls.destroy();
                    break;
                }
              }
            });
          },
        },
        icons: {
          loading:
            '<img src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MCIgaGVpZ2h0PSI1MCIgdmlld0JveD0iMCAwIDUwIDUwIj48cGF0aCBkPSJNMjUuMjUxIDYuNDYxYy0xMC4zMTggMC0xOC42ODMgOC4zNjUtMTguNjgzIDE4LjY4M2g0LjA2OGMwLTguMDcgNi41NDUtMTQuNjE1IDE0LjYxNS0xNC42MTVWNi40NjF6IiBmaWxsPSIjMDA5Njg4Ij48YW5pbWF0ZVRyYW5zZm9ybSBhdHRyaWJ1dGVOYW1lPSJ0cmFuc2Zvcm0iIGF0dHJpYnV0ZVR5cGU9IlhNTCIgZHVyPSIxcyIgZnJvbT0iMCAyNSAyNSIgcmVwZWF0Q291bnQ9ImluZGVmaW5pdGUiIHRvPSIzNjAgMjUgMjUiIHR5cGU9InJvdGF0ZSIvPjwvcGF0aD48L3N2Zz4=">',
        },
        settings: [
          {
            html: blockAdEnabled ? '關閉去廣告' : '開啟去廣告',
            icon: '<text x="50%" y="50%" font-size="20" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">AD</text>',
            tooltip: blockAdEnabled ? '目前開啟' : '目前關閉',
            onClick() {
              const newVal = !blockAdEnabled;
              try {
                localStorage.setItem('enable_blockad', String(newVal));
                if (artPlayerRef.current) {
                  resumeTimeRef.current = artPlayerRef.current.currentTime;
                  if (
                    artPlayerRef.current.video &&
                    artPlayerRef.current.video.hls
                  ) {
                    artPlayerRef.current.video.hls.destroy();
                  }
                  artPlayerRef.current.destroy();
                  artPlayerRef.current = null;
                }
                setBlockAdEnabled(newVal);
              } catch (_) {
                // ignore
              }
              return newVal ? '目前開啟' : '目前關閉';
            },
          },
        ],
        // 控制栏配置
        controls: [
          {
            position: 'left',
            index: 13,
            html: '<i class="art-icon flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" fill="currentColor"/></svg></i>',
            tooltip: '播放下一集',
            click: function () {
              handleNextEpisode();
            },
          },
        ],
      });

      // 监听播放器事件
      artPlayerRef.current.on('ready', () => {
        setError(null);
        setPipSupported(
          isPictureInPictureSupported(document, artPlayerRef.current?.video)
        );
      });

      artPlayerRef.current.on('video:play', () => {
        if (navigator.mediaSession)
          navigator.mediaSession.playbackState = 'playing';
      });
      artPlayerRef.current.on('video:pause', () => {
        if (navigator.mediaSession)
          navigator.mediaSession.playbackState = 'paused';
        syncMediaSessionPosition();
      });
      artPlayerRef.current.on('video:loadedmetadata', syncMediaSessionPosition);
      artPlayerRef.current.on('video:seeked', syncMediaSessionPosition);
      artPlayerRef.current.on('video:ratechange', syncMediaSessionPosition);

      artPlayerRef.current.on('video:volumechange', () => {
        lastVolumeRef.current = artPlayerRef.current.volume;
      });

      // 监听视频可播放事件，这时恢复播放进度更可靠
      artPlayerRef.current.on('video:canplay', () => {
        // 若存在需要恢复的播放进度，则跳转
        if (resumeTimeRef.current && resumeTimeRef.current > 0) {
          try {
            const duration = artPlayerRef.current.duration || 0;
            let target = resumeTimeRef.current;
            if (duration && target >= duration - 2) {
              target = Math.max(0, duration - 5);
            }
            artPlayerRef.current.currentTime = target;
            console.log('成功恢复播放进度到:', resumeTimeRef.current);
          } catch (err) {
            console.warn('恢复播放进度失败:', err);
          }
          resumeTimeRef.current = null;
        }

        setTimeout(() => {
          if (
            Math.abs(artPlayerRef.current.volume - lastVolumeRef.current) > 0.01
          ) {
            artPlayerRef.current.volume = lastVolumeRef.current;
          }
          artPlayerRef.current.notice.show = '';
        }, 0);
      });

      artPlayerRef.current.on('error', (err: any) => {
        console.error('播放器错误:', err);
        if (artPlayerRef.current.currentTime > 0) {
          return;
        }
        setError('影片播放失敗');
      });

      // 监听视频播放结束事件，自动播放下一集
      artPlayerRef.current.on('video:ended', () => {
        const d = detailRef.current;
        const idx = currentEpisodeIndexRef.current;
        if (d && d.episodes && idx < d.episodes.length - 1) {
          setTimeout(() => {
            setCurrentEpisodeIndex(idx + 1);
          }, 1000);
        }
      });

      artPlayerRef.current.on('video:timeupdate', () => {
        maybePreloadNextEpisode();
        const now = Date.now();
        if (now - lastSaveTimeRef.current > 5000) {
          saveCurrentPlayProgress();
          lastSaveTimeRef.current = now;
        }
      });

      artPlayerRef.current.on('pause', () => {
        saveCurrentPlayProgress();
      });

      if (artPlayerRef.current?.video) {
        ensureVideoSource(
          artPlayerRef.current.video as HTMLVideoElement,
          videoUrl
        );
      }
    } catch (err) {
      console.error('创建播放器失败:', err);
      setError('播放器初始化失敗');
    }
  }, [Artplayer, Hls, videoUrl, loading, blockAdEnabled, useWebPlayer]);

  // 当组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, []);

  if (loading) {
    return (
      <PageLayout activePath='/play'>
        <div className='flex min-h-[calc(100vh-72px)] items-center justify-center px-6'>
          <div className='w-full max-w-xl border border-cinema-line bg-cinema-surface px-8 py-14 text-center'>
            <LoaderCircle className='mx-auto h-9 w-9 animate-spin text-cinema-accent' />
            <p className='mt-6 font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
              Preparing screening
            </p>
            <h1 className='mt-2 font-display text-4xl font-black'>
              <Zh>{loadingMessage}</Zh>
            </h1>
            <div className='mx-auto mt-7 h-1 max-w-sm bg-cinema-line'>
              <div
                className='h-full bg-cinema-accent transition-[width] duration-700'
                style={{
                  width:
                    loadingStage === 'searching'
                      ? '33%'
                      : loadingStage === 'fetching'
                      ? '66%'
                      : '100%',
                }}
              />
            </div>
          </div>
        </div>
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout activePath='/play'>
        <div className='flex min-h-[calc(100vh-72px)] items-center justify-center px-6'>
          <div className='w-full max-w-xl border border-cinema-line bg-cinema-surface px-8 py-14 text-center'>
            <AlertTriangle className='mx-auto h-9 w-9 text-cinema-accent' />
            <p className='mt-5 font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
              Playback unavailable
            </p>
            <h1 className='mt-2 font-display text-4xl font-black'>
              暫時無法播放
            </h1>
            <p className='mt-4 text-sm leading-7 text-cinema-muted'>
              <Zh>{error}</Zh>
            </p>
            <div className='mt-8 grid gap-3 sm:grid-cols-2'>
              <button
                onClick={() =>
                  videoTitle
                    ? router.push(`/search?q=${encodeURIComponent(videoTitle)}`)
                    : router.back()
                }
                className='bg-cinema-accent px-6 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
              >
                {videoTitle ? '返回搜尋' : '返回上頁'}
              </button>
              <button
                onClick={() => window.location.reload()}
                className='border border-cinema-line px-6 py-3 font-mono text-xs uppercase tracking-widest text-cinema-text hover:border-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
              >
                重新嘗試
              </button>
            </div>
          </div>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout activePath='/play'>
      <div className='mx-auto max-w-screen-2xl px-4 py-8 sm:px-8 sm:py-12'>
        <div className='mb-6 flex items-end justify-between border-b border-cinema-line pb-5'>
          <div>
            <p className='font-mono text-[10px] uppercase tracking-[0.24em] text-cinema-accent'>
              Now screening
            </p>
            <h1 className='mt-1 font-display text-4xl font-black tracking-tight sm:text-6xl'>
              {videoTitle ? <Zh>{videoTitle}</Zh> : '未命名影片'}
            </h1>
            {totalEpisodes > 1 && (
              <p className='mt-2 font-mono text-xs uppercase tracking-widest text-cinema-muted'>
                第 {currentEpisodeIndex + 1} 集 / 共 {totalEpisodes} 集
              </p>
            )}
          </div>
          <div className='flex items-center gap-2'>
            <CastButton
              getMedia={() =>
                videoUrl
                  ? {
                      url: videoUrl,
                      title: sessionTitle || '未命名影片',
                      subtitle:
                        totalEpisodes > 1
                          ? `第 ${currentEpisodeIndex + 1} 集`
                          : undefined,
                      poster: videoCover,
                      currentTime: artPlayerRef.current?.currentTime || 0,
                    }
                  : null
              }
              onCastStarted={() => artPlayerRef.current?.pause()}
            />
            {pipSupported && (
              <button
                type='button'
                onClick={togglePictureInPicture}
                className='flex items-center gap-2 border border-cinema-line px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
                title='子母畫面'
                aria-label='子母畫面'
              >
                <PictureInPicture2 className='h-4 w-4' />
                <span className='hidden sm:inline'>子母畫面</span>
              </button>
            )}
            <button
              onClick={() =>
                setIsEpisodeSelectorCollapsed(!isEpisodeSelectorCollapsed)
              }
              className='hidden items-center gap-2 border border-cinema-line px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent lg:flex'
              title={
                isEpisodeSelectorCollapsed ? '顯示選集面板' : '隱藏選集面板'
              }
            >
              <PanelRightClose
                className={`h-4 w-4 ${
                  isEpisodeSelectorCollapsed ? 'rotate-180' : ''
                }`}
              />
              {isEpisodeSelectorCollapsed ? '顯示面板' : '隱藏面板'}
            </button>
          </div>
        </div>

        <div
          className={`grid gap-4 lg:h-[540px] xl:h-[680px] ${
            isEpisodeSelectorCollapsed
              ? 'grid-cols-1'
              : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px]'
          }`}
        >
          <div className='relative h-[300px] w-full overflow-hidden border border-cinema-line bg-black sm:h-[460px] lg:h-full'>
            <div ref={artRef} className='h-full w-full' />
            {nativeState.kind !== 'idle' && !useWebPlayer && (
              <NativePlayerPanel
                state={nativeState}
                episodeLabel={
                  totalEpisodes > 1 ? `第 ${currentEpisodeIndex + 1} 集` : ''
                }
                onResume={resumeNativePlayer}
                onUseWebPlayer={() => {
                  const last = lastNativeProgressRef.current;
                  if (last && last.episodeIndex === currentEpisodeIndex) {
                    resumeTimeRef.current = last.positionSeconds;
                  }
                  setNativeState({ kind: 'idle' });
                  setUseWebPlayer(true);
                }}
              />
            )}
          </div>
          <div
            className={`h-[360px] overflow-hidden lg:h-full ${
              isEpisodeSelectorCollapsed ? 'lg:hidden' : ''
            }`}
          >
            <EpisodeSelector
              totalEpisodes={totalEpisodes}
              value={currentEpisodeIndex + 1}
              onChange={handleEpisodeChange}
              onSourceChange={handleSourceChange}
              currentSource={currentSource}
              currentId={currentId}
              videoTitle={videoTitle}
              availableSources={availableSources}
              onSearchSources={handleSearchSources}
              sourceSearchLoading={sourceSearchLoading}
              sourceSearchError={sourceSearchError}
            />
          </div>
        </div>

        <section className='mt-12 grid gap-8 border-t border-cinema-line pt-10 md:grid-cols-[220px_minmax(0,1fr)]'>
          <div className='relative mx-auto aspect-[2/3] w-44 overflow-hidden border border-cinema-line md:mx-0 md:w-full'>
            <PosterArtwork
              src={videoCover}
              title={videoTitle || '未命名影片'}
              year={detail?.year || videoYear}
              type={detail?.type_name || detail?.class}
              sizes='220px'
            />
          </div>
          <div className='min-w-0'>
            <h2 className='flex items-center font-display text-4xl font-black tracking-tight sm:text-6xl'>
              {videoTitle ? <Zh>{videoTitle}</Zh> : '未命名影片'}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleFavorite();
                }}
                aria-label={favorited ? '取消收藏' : '加入收藏'}
                className='ml-3 flex-shrink-0 text-cinema-muted transition hover:text-cinema-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent'
              >
                <FavoriteIcon filled={favorited} />
              </button>
            </h2>

            <div className='mt-5 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-cinema-muted'>
              {detail?.class && (
                <span className='border border-cinema-accent px-2 py-1 text-cinema-accent'>
                  <Zh>{detail.class}</Zh>
                </span>
              )}
              {(detail?.year || videoYear) && (
                <span className='border border-cinema-line px-2 py-1'>
                  {detail?.year || videoYear}
                </span>
              )}
              {detail?.source_name && (
                <span className='border border-cinema-line px-2 py-1'>
                  <Zh>{detail.source_name}</Zh>
                </span>
              )}
              {detail?.type_name && (
                <span className='border border-cinema-line px-2 py-1'>
                  <Zh>{detail.type_name}</Zh>
                </span>
              )}
            </div>
            {detail?.desc && (
              <div
                className='mt-7 max-w-4xl whitespace-pre-line text-sm leading-7 text-cinema-muted sm:text-base'
                style={{ whiteSpace: 'pre-line' }}
              >
                <Zh>{detail.desc}</Zh>
              </div>
            )}
          </div>
        </section>
      </div>
    </PageLayout>
  );
}

function formatSeconds(total: number) {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// Shown over the player area while the Android TV native player is in use.
function NativePlayerPanel({
  state,
  episodeLabel,
  onResume,
  onUseWebPlayer,
}: {
  state:
    | { kind: 'playing' }
    | { kind: 'returned'; positionSeconds: number }
    | { kind: 'error'; message: string };
  episodeLabel: string;
  onResume: () => void;
  onUseWebPlayer: () => void;
}) {
  const buttonBase =
    'px-6 py-3 font-mono text-xs uppercase tracking-widest focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white';
  return (
    <div className='absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center'>
      {state.kind === 'error' ? (
        <>
          <AlertTriangle className='h-9 w-9 text-cinema-accent' />
          <p className='text-lg font-bold text-cinema-text'>這個來源無法播放</p>
          <p className='max-w-md text-sm text-cinema-muted'>
            <Zh>{state.message}</Zh>
          </p>
          <p className='text-sm text-cinema-muted'>
            請在「播放來源」選擇其他來源，或再試一次。
          </p>
        </>
      ) : state.kind === 'returned' ? (
        <p className='text-lg font-bold text-cinema-text'>
          {episodeLabel} 看到 {formatSeconds(state.positionSeconds)}
        </p>
      ) : (
        <p className='text-lg font-bold text-cinema-text'>
          正在電視播放器播放 {episodeLabel}
        </p>
      )}
      <div className='flex flex-wrap justify-center gap-3'>
        <button
          autoFocus
          onClick={onResume}
          className={`bg-cinema-accent font-bold text-black ${buttonBase}`}
        >
          {state.kind === 'error' ? '再試一次' : '繼續播放'}
        </button>
        <button
          onClick={onUseWebPlayer}
          className={`border border-cinema-line text-cinema-text ${buttonBase}`}
        >
          改用網頁播放器
        </button>
      </div>
    </div>
  );
}

// FavoriteIcon 组件
const FavoriteIcon = ({ filled }: { filled: boolean }) => {
  if (filled) {
    return (
      <svg
        className='h-7 w-7'
        viewBox='0 0 24 24'
        xmlns='http://www.w3.org/2000/svg'
      >
        <path
          d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
          fill='#ffb23f'
          stroke='#ffb23f'
          strokeWidth='2'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      </svg>
    );
  }
  return <Heart className='h-7 w-7 stroke-[1] text-cinema-muted' />;
};

export default function PlayPage() {
  return (
    <Suspense fallback={<div className='min-h-screen bg-cinema-bg' />}>
      <PlayPageClient />
    </Suspense>
  );
}
