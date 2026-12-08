'use client';

import { LoaderCircle, LockKeyhole } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

import { safeRedirect } from '@/lib/safe-redirect';
import { Zh } from '@/lib/zh-display';

import { useSite } from '@/components/SiteProvider';

function LoginPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { siteName } = useSite();

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  const shouldAskUsername = storageType !== 'localstorage';
  // D1 mode: accounts are created only through invite links
  const enableRegister =
    process.env.NEXT_PUBLIC_ENABLE_REGISTER === 'true' &&
    storageType !== 'cloudflare-d1';

  const redirectAfterSuccess = () => {
    router.replace(safeRedirect(searchParams.get('redirect')));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!password || (shouldAskUsername && !username)) return;

    try {
      setLoading(true);
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          ...(shouldAskUsername ? { username } : {}),
        }),
      });
      if (response.ok) {
        redirectAfterSuccess();
      } else if (response.status === 401) {
        setError('帳號或密碼不正確，請再試一次。');
      } else if (response.status === 429) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        // The middleware's in-memory limiter answers in English.
        setError(
          data.error && data.error !== 'Too many requests'
            ? data.error
            : '嘗試次數過多，請稍後再試。'
        );
      } else {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(data.error ?? '伺服器暫時無法處理登入。');
      }
    } catch {
      setError('網路連線失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setError(null);
    if (!password || !username) return;
    try {
      setLoading(true);
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (response.ok) {
        redirectAfterSuccess();
      } else {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(data.error ?? '伺服器暫時無法完成註冊。');
      }
    } catch {
      setError('網路連線失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  };

  const fieldClasses =
    'mt-2 h-12 w-full border border-cinema-line bg-cinema-bg px-4 text-cinema-text placeholder:text-cinema-muted focus:border-cinema-accent focus:outline-none focus:ring-1 focus:ring-cinema-accent';

  return (
    <main className='relative grid min-h-screen overflow-hidden bg-cinema-bg text-cinema-text lg:grid-cols-[minmax(0,1.2fr)_minmax(420px,0.8fr)]'>
      <div className='pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(255,178,63,0.15),transparent_28%),linear-gradient(120deg,transparent_0%,rgba(255,255,255,0.025)_50%,transparent_50%)]' />
      <section className='relative hidden border-r border-cinema-line p-12 lg:flex lg:flex-col lg:justify-between'>
        <p className='font-display text-3xl font-black uppercase tracking-tight'>
          {siteName}
        </p>
        <div className='max-w-3xl'>
          <p className='font-mono text-[11px] uppercase tracking-[0.3em] text-cinema-accent'>
            Private screening room
          </p>
          <h1 className='mt-5 font-display text-[clamp(4rem,8vw,9rem)] font-black uppercase leading-[0.78] tracking-[-0.055em]'>
            今晚
            <br />
            看什麼
          </h1>
          <p className='mt-8 max-w-md text-sm leading-7 text-cinema-muted'>
            登入後繼續你的觀看進度、收藏與搜尋紀錄。MoonTV
            不會在這裡顯示虛構的片單或來源狀態。
          </p>
        </div>
        <p className='font-mono text-[9px] uppercase tracking-[0.24em] text-cinema-muted'>
          MoonTV · marquee edition
        </p>
      </section>

      <section className='relative flex items-center justify-center px-5 py-12 sm:px-10'>
        <div className='w-full max-w-md border border-cinema-line bg-cinema-surface p-7 shadow-2xl sm:p-10'>
          <LockKeyhole className='h-7 w-7 text-cinema-accent' />
          <p className='mt-6 font-mono text-[10px] uppercase tracking-[0.25em] text-cinema-accent'>
            Members only
          </p>
          <h2 className='mt-2 font-display text-5xl font-black uppercase tracking-tight'>
            登入放映室
          </h2>
          <p className='mt-3 text-sm leading-6 text-cinema-muted'>
            {shouldAskUsername
              ? '輸入帳號與密碼以同步個人資料。'
              : `輸入 ${siteName} 的存取密碼。`}
          </p>

          <form onSubmit={handleSubmit} className='mt-8 space-y-5'>
            {shouldAskUsername && (
              <label className='block font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                使用者名稱
                <input
                  id='username'
                  type='text'
                  autoComplete='username'
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder='輸入使用者名稱'
                  className={fieldClasses}
                />
              </label>
            )}
            <label className='block font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
              存取密碼
              <input
                id='password'
                type='password'
                autoComplete='current-password'
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder='輸入密碼'
                className={fieldClasses}
              />
            </label>

            {error && (
              <p
                role='alert'
                className='border border-cinema-accent/50 bg-cinema-accent/10 px-4 py-3 text-sm text-cinema-text'
              >
                <Zh>{error}</Zh>
              </p>
            )}

            <div
              className={`grid gap-3 ${
                shouldAskUsername && enableRegister ? 'sm:grid-cols-2' : ''
              }`}
            >
              {shouldAskUsername && enableRegister && (
                <button
                  type='button'
                  onClick={handleRegister}
                  disabled={!password || !username || loading}
                  className='border border-cinema-line px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-cinema-text transition hover:border-cinema-accent disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cinema-accent'
                >
                  註冊
                </button>
              )}
              <button
                type='submit'
                disabled={
                  !password || loading || (shouldAskUsername && !username)
                }
                className='flex items-center justify-center bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
              >
                {loading && (
                  <LoaderCircle className='mr-2 h-4 w-4 animate-spin' />
                )}
                {loading ? '處理中…' : '進入 MoonTV'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className='min-h-screen bg-cinema-bg' />}>
      <LoginPageClient />
    </Suspense>
  );
}
