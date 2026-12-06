'use client';

import { ArrowLeft, Search, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { useSite } from './SiteProvider';

interface SidebarProps {
  activePath?: string;
}

const navItems = [
  { label: '首頁', href: '/', match: '/' },
  {
    label: '片庫',
    href: '/douban?type=movie&tag=热门&title=熱門電影',
    match: '/douban',
  },
  { label: '收藏', href: '/?tab=favorites', match: 'favorites' },
  { label: '觀看紀錄', href: '/?tab=history', match: 'history' },
];

export default function Sidebar({ activePath }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { siteName } = useSite();
  const current = activePath || pathname;

  const isActive = (match: string) => {
    if (match === '/') return current === '/';
    if (match.startsWith('/')) return current.startsWith(match);
    return current.includes(match);
  };

  return (
    <header className='sticky top-0 z-40 border-b border-cinema-line bg-cinema-bg/90 backdrop-blur-xl'>
      <div className='mx-auto flex h-[72px] max-w-[1600px] items-center gap-7 px-4 sm:px-8 lg:px-12'>
        {current === '/play' && (
          <button
            type='button'
            onClick={() => router.back()}
            aria-label='返回上一頁'
            className='hidden h-10 w-10 items-center justify-center rounded-full border border-cinema-line-strong text-cinema-muted transition hover:text-cinema-text md:flex'
          >
            <ArrowLeft className='h-5 w-5' />
          </button>
        )}

        <Link
          href='/'
          aria-label={`${siteName} 首頁`}
          className='flex shrink-0 items-center gap-2 font-display text-2xl font-black uppercase tracking-wide text-cinema-text'
        >
          <span className='h-5 w-5 rounded-full bg-[radial-gradient(circle_at_35%_35%,#fff3d6,var(--cinema-accent)_55%,#b06d00)] shadow-[0_0_18px_rgba(255,178,63,.45)]' />
          {siteName}
        </Link>

        <nav
          aria-label='主要導覽'
          className='hidden items-center gap-7 md:flex'
        >
          {navItems.map((item) => {
            const active = isActive(item.match);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative py-6 text-sm font-medium transition-colors ${
                  active
                    ? 'text-cinema-text after:absolute after:inset-x-0 after:bottom-3 after:h-0.5 after:rounded-full after:bg-cinema-accent'
                    : 'text-cinema-muted hover:text-cinema-text'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className='ml-auto flex items-center gap-2'>
          <Link
            href='/search'
            aria-label='搜尋片名'
            className='hidden h-10 w-64 items-center gap-2 rounded-full border border-cinema-line bg-white/[0.06] px-4 text-sm text-cinema-faint transition hover:border-cinema-line-strong hover:text-cinema-muted lg:flex'
          >
            <Search className='h-4 w-4' />
            搜尋片名
            <kbd className='ml-auto rounded border border-cinema-line-strong px-1.5 py-0.5 font-mono text-[9px]'>
              /
            </kbd>
          </Link>
          <Link
            href='/admin'
            aria-label='我的帳號'
            className='flex h-9 w-9 items-center justify-center rounded-full border border-cinema-line-strong bg-cinema-raised text-cinema-muted hover:text-cinema-text'
          >
            <User className='h-4 w-4' />
          </Link>
        </div>
      </div>
    </header>
  );
}
