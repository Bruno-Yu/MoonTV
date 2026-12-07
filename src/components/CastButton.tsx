'use client';

/* eslint-disable @typescript-eslint/no-explicit-any */
import { Cast } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  buildCastMedia,
  CastMediaInput,
  initCastContext,
  isCastButtonVisible,
  loadCastSdk,
  toLoadRequest,
} from '@/lib/cast';

interface CastButtonProps {
  /** Called on click: what to send to the TV (current episode and position). */
  getMedia: () => CastMediaInput | null;
  /** Called once the TV accepted the media (e.g. pause local playback). */
  onCastStarted?: () => void;
}

/**
 * 投放到 Chromecast / Google TV。只有在找到投放裝置時才會出現
 * （Android 與桌面版 Chrome）；iOS 上不載入 SDK，改用播放器內建的 AirPlay。
 */
export default function CastButton({
  getMedia,
  onCastStarted,
}: CastButtonProps) {
  const [castState, setCastState] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const ctxRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    let ctx: any = null;
    let listener: ((e: any) => void) | null = null;

    loadCastSdk().then((ok) => {
      if (!ok || cancelled) return;
      const w = window as any;
      try {
        ctx = initCastContext(w);
      } catch {
        return;
      }
      ctxRef.current = ctx;
      setCastState(ctx.getCastState());
      listener = (e: any) => setCastState(e.castState);
      ctx.addEventListener(
        w.cast.framework.CastContextEventType.CAST_STATE_CHANGED,
        listener
      );
    });

    return () => {
      cancelled = true;
      if (ctx && listener) {
        const w = window as any;
        ctx.removeEventListener(
          w.cast.framework.CastContextEventType.CAST_STATE_CHANGED,
          listener
        );
      }
    };
  }, []);

  if (!isCastButtonVisible(castState)) return null;

  const handleClick = async () => {
    const ctx = ctxRef.current;
    const input = getMedia();
    if (!ctx || !input) return;
    setMessage('');
    try {
      if (!ctx.getCurrentSession()) await ctx.requestSession();
      const session = ctx.getCurrentSession();
      if (!session) return;
      setMessage('傳送中…');
      await session.loadMedia(
        toLoadRequest(window as any, buildCastMedia(input))
      );
      setMessage('');
      onCastStarted?.();
    } catch (err: any) {
      // requestSession rejects with 'cancel' when the user closes the picker.
      if (err === 'cancel' || err?.code === 'cancel') {
        setMessage('');
        return;
      }
      setMessage('投放失敗：電視可能無法讀取這個播放來源，請換一個來源再試。');
    }
  };

  const connected = castState === 'CONNECTED';
  return (
    <div className='flex items-center gap-2'>
      {message && (
        <span role='status' className='max-w-[14rem] text-xs text-cinema-muted'>
          {message}
        </span>
      )}
      <button
        type='button'
        onClick={handleClick}
        className={`flex items-center gap-2 border px-4 py-2 font-mono text-[10px] uppercase tracking-widest transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinema-accent ${
          connected
            ? 'border-cinema-accent text-cinema-accent'
            : 'border-cinema-line text-cinema-muted hover:border-cinema-accent hover:text-cinema-accent'
        }`}
        title={connected ? '投放到電視（已連線）' : '投放到電視'}
        aria-label='投放到電視'
      >
        <Cast className='h-4 w-4' />
        <span className='hidden sm:inline'>
          {connected ? '投放中' : '投放'}
        </span>
      </button>
    </div>
  );
}
