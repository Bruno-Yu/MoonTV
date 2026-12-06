'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';

import { Zh } from '@/lib/zh-display';

interface TextCoverProps {
  title: string;
  year?: string;
  type?: string;
  className?: string;
}

const coverPalettes = [
  ['#2b2118', '#ffb23f'],
  ['#161e2b', '#e3b967'],
  ['#261923', '#d9a45f'],
  ['#17241f', '#efbd72'],
] as const;

function paletteIndex(title: string) {
  return Array.from(title).reduce(
    (hash, character) => (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0,
    0
  );
}

export function TextCover({
  title,
  year,
  type,
  className = '',
}: TextCoverProps) {
  const palette = useMemo(
    () => coverPalettes[paletteIndex(title) % coverPalettes.length],
    [title]
  );

  return (
    <div
      role='img'
      aria-label={`${title || '未命名影片'}文字封面`}
      data-testid='text-cover'
      data-palette={paletteIndex(title) % coverPalettes.length}
      className={`relative flex h-full w-full flex-col overflow-hidden bg-cinema-raised p-3 text-cinema-text ${className}`}
      style={{
        background: `linear-gradient(145deg, ${palette[0]} 0%, #0a0a0c 76%)`,
      }}
    >
      <span
        aria-hidden='true'
        className='absolute -right-8 -top-8 h-28 w-28 rounded-full opacity-20 blur-2xl'
        style={{ backgroundColor: palette[1] }}
      />
      <span className='font-mono text-[9px] uppercase tracking-[0.2em] text-cinema-muted'>
        MoonTV selection
      </span>
      <span className='my-auto max-h-[72%] break-words text-center text-xl font-black leading-tight tracking-tight [writing-mode:vertical-rl] sm:text-2xl'>
        {title ? <Zh>{title}</Zh> : '未命名影片'}
      </span>
      {(year || type) && (
        <span className='font-mono text-[9px] tracking-wide text-cinema-muted'>
          {[year, type].filter(Boolean).join(' · ')}
        </span>
      )}
    </div>
  );
}

interface PosterArtworkProps extends TextCoverProps {
  src?: string;
  sizes?: string;
  priority?: boolean;
  onLoad?: () => void;
}

export function PosterArtwork({
  src,
  title,
  year,
  type,
  sizes = '(max-width: 640px) 33vw, 180px',
  priority = false,
  onLoad,
  className = '',
}: PosterArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    return (
      <TextCover title={title} year={year} type={type} className={className} />
    );
  }

  return (
    <Image
      src={src}
      alt={`${title}海報`}
      fill
      sizes={sizes}
      priority={priority}
      referrerPolicy='no-referrer'
      className={`object-cover ${className}`}
      onLoad={onLoad}
      onError={() => setFailed(true)}
    />
  );
}
