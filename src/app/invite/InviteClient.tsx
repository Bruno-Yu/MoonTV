'use client';

import { LoaderCircle, Ticket } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatTime } from '@/lib/account-format';
import { Zh } from '@/lib/zh-display';

import { useSite } from '@/components/SiteProvider';

type Status =
  | 'loading'
  | 'active'
  | 'used'
  | 'expired'
  | 'revoked'
  | 'invalid'
  | 'error';

const DEAD: Record<string, string> = {
  used: '這個邀請連結已經用過了。',
  expired: '這個邀請連結已過期，請向站長索取新的連結。',
  revoked: '這個邀請連結已被撤銷。',
  invalid: '這個邀請連結無效，請確認網址是否完整。',
  error: '暫時無法確認邀請連結，請稍後再試。',
};

const field =
  'mt-2 h-12 w-full border border-cinema-line bg-cinema-bg px-4 text-cinema-text placeholder:text-cinema-muted focus:border-cinema-accent focus:outline-none focus:ring-1 focus:ring-cinema-accent';

export default function InviteClient({ token }: { token: string }) {
  const { siteName } = useSite();
  const [status, setStatus] = useState<Status>('loading');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status', token }),
    })
      .then((r) => r.json())
      .then((d: { status?: Status; expiresAt?: number }) => {
        setStatus(d.status ?? 'invalid');
        setExpiresAt(d.expiresAt ?? null);
      })
      .catch(() => setStatus('error'));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('兩次輸入的密碼不一致');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, username, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        status?: Status;
      };
      if (res.ok) {
        window.location.href = '/';
        return;
      }
      if (res.status === 410) setStatus(data.status ?? 'invalid');
      setError(data.error ?? '建立帳號失敗');
    } catch {
      setError('網路連線失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className='relative flex min-h-screen items-center justify-center overflow-hidden bg-cinema-bg px-5 py-12 text-cinema-text'>
      <div className='pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(255,178,63,0.16),transparent_30%)]' />
      <div className='relative w-full max-w-md border border-cinema-line bg-cinema-surface p-7 shadow-2xl sm:p-10'>
        <Ticket className='h-7 w-7 text-cinema-accent' />
        <p className='mt-6 font-mono text-[10px] uppercase tracking-[0.25em] text-cinema-accent'>
          Admit one
        </p>
        <h1 className='mt-2 font-display text-4xl font-black uppercase tracking-tight'>
          加入 {siteName}
        </h1>

        {status === 'loading' && (
          <p className='mt-6 flex items-center gap-2 text-sm text-cinema-muted'>
            <LoaderCircle className='h-4 w-4 animate-spin' /> 確認邀請中…
          </p>
        )}

        {status !== 'loading' && status !== 'active' && (
          <p
            role='alert'
            className='mt-6 border border-cinema-accent/50 bg-cinema-accent/10 px-4 py-3 text-sm'
          >
            {DEAD[status]}
          </p>
        )}

        {status === 'active' && (
          <>
            <p className='mt-3 text-sm leading-6 text-cinema-muted'>
              你收到了一張邀請。設定使用者名稱與密碼即可開始觀看，
              播放紀錄與收藏只有你自己看得到。
              {expiresAt && <> 連結有效到 {formatTime(expiresAt)}。</>}
            </p>
            <form onSubmit={submit} className='mt-8 space-y-5'>
              <label className='block font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                使用者名稱
                <input
                  type='text'
                  autoComplete='username'
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder='2–32 字，可用中英文、數字、_ . -'
                  className={field}
                />
              </label>
              <label className='block font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                密碼（至少 8 字）
                <input
                  type='password'
                  autoComplete='new-password'
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={field}
                />
              </label>
              <label className='block font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                再輸入一次密碼
                <input
                  type='password'
                  autoComplete='new-password'
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className={field}
                />
              </label>
              {error && (
                <p
                  role='alert'
                  className='border border-cinema-accent/50 bg-cinema-accent/10 px-4 py-3 text-sm'
                >
                  <Zh>{error}</Zh>
                </p>
              )}
              <button
                type='submit'
                disabled={busy || !username || password.length < 8 || !confirm}
                className='flex w-full items-center justify-center bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40'
              >
                {busy && <LoaderCircle className='mr-2 h-4 w-4 animate-spin' />}
                {busy ? '建立中…' : '建立帳號並進入'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
