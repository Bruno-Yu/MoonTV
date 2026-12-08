'use client';

import { Clapperboard, Heart, Home, Search, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface MobileBottomNavProps {
  activePath?: string;
}

const navItems = [
  { icon: Home, label: '首頁', href: '/', match: '/' },
  { icon: Search, label: '搜尋', href: '/search', match: '/search' },
  { icon: Clapperboard, label: '片庫', href: '/library', match: '/library' },
  { icon: Heart, label: '收藏', href: '/?tab=favorites', match: 'favorites' },
  { icon: User, label: '我的', href: '/account', match: '/account' },
];

export default function MobileBottomNav({ activePath }: MobileBottomNavProps) {
  const pathname = usePathname();
  const current = activePath || pathname;

  return (
    <nav
      aria-label='手機導覽'
      className='fixed inset-x-0 bottom-0 z-50 border-t border-cinema-line bg-cinema-bg/90 px-2 pt-2 backdrop-blur-xl md:hidden'
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <ul className='grid grid-cols-5'>
        {navItems.map((item) => {
          const active =
            item.match === '/' ? current === '/' : current.includes(item.match);
          const Icon = item.icon;

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition ${
                  active ? 'text-cinema-accent' : 'text-cinema-faint'
                }`}
              >
                <Icon className='h-5 w-5' />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
