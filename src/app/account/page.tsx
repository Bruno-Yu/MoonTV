'use client';

import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { formatTime, ROLE_LABEL } from '@/lib/account-format';
import { Zh } from '@/lib/zh-display';

import LoginTable, { LoginEvent } from '@/components/LoginTable';
import PageLayout from '@/components/PageLayout';

interface Profile {
  username: string;
  role: 'owner' | 'admin' | 'user';
  createdAt: number | null;
  lastLoginAt: number | null;
  canChangePassword: boolean;
  recentLogins: LoginEvent[];
}

const field =
  'mt-2 h-11 w-full border border-cinema-line bg-cinema-bg px-3 text-cinema-text placeholder:text-cinema-faint focus:border-cinema-accent focus:outline-none focus:ring-1 focus:ring-cinema-accent';
const label =
  'block font-mono text-[10px] uppercase tracking-widest text-cinema-muted';
const primaryBtn =
  'bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40';

export default function AccountPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/account');
    if (res.status === 401) {
      window.location.href = '/login?redirect=/account';
      return;
    }
    if (!res.ok) {
      setError('讀取帳號資料失敗');
      return;
    }
    setProfile(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const logout = async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  return (
    <PageLayout activePath='/account'>
      <div className='mx-auto max-w-4xl px-4 py-10 sm:px-8'>
        <p className='font-mono text-[11px] uppercase tracking-[0.3em] text-cinema-accent'>
          Your ticket
        </p>
        <h1 className='mt-3 font-display text-5xl font-black uppercase tracking-tight'>
          我的帳號
        </h1>

        {error && (
          <p
            role='alert'
            className='mt-6 border border-cinema-bad/60 px-4 py-3 text-sm'
          >
            {error}
          </p>
        )}

        {profile && (
          <>
            <section className='mt-8 grid gap-px border border-cinema-line bg-cinema-line sm:grid-cols-4'>
              {[
                ['使用者', profile.username],
                ['身分', ROLE_LABEL[profile.role]],
                ['加入時間', formatTime(profile.createdAt)],
                ['上次登入', formatTime(profile.lastLoginAt)],
              ].map(([k, v]) => (
                <div key={k} className='bg-cinema-surface p-4'>
                  <p className='font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                    {k}
                  </p>
                  <p
                    className='mt-2 truncate text-lg font-semibold'
                    data-testid={`profile-${k}`}
                  >
                    {v}
                  </p>
                </div>
              ))}
            </section>

            <div className='mt-6 flex flex-wrap gap-3'>
              {profile.role !== 'user' && (
                <Link
                  href='/admin'
                  className='inline-flex items-center gap-2 border border-cinema-accent px-4 py-2.5 font-mono text-xs uppercase tracking-widest text-cinema-accent hover:bg-cinema-accent hover:text-black'
                >
                  <ShieldCheck className='h-4 w-4' />
                  帳號管理
                </Link>
              )}
              <button
                type='button'
                onClick={logout}
                className='inline-flex items-center gap-2 border border-cinema-line-strong px-4 py-2.5 font-mono text-xs uppercase tracking-widest text-cinema-muted hover:text-cinema-text'
              >
                <LogOut className='h-4 w-4' />
                登出（所有裝置）
              </button>
            </div>

            {profile.canChangePassword ? (
              <PasswordForm />
            ) : (
              <p className='mt-10 border border-cinema-line bg-cinema-surface p-5 text-sm text-cinema-muted'>
                {profile.role === 'owner'
                  ? '站長密碼由 Cloudflare 環境變數 PASSWORD 設定，請在 Cloudflare Pages 設定中修改。'
                  : '目前的儲存模式不支援修改密碼。'}
              </p>
            )}

            <section className='mt-12'>
              <h2 className='font-display text-2xl font-black uppercase tracking-tight'>
                最近登入
              </h2>
              <p className='mt-1 text-sm text-cinema-muted'>
                如果看到不認得的登入，請立即修改密碼並通知站長。
              </p>
              <LoginTable events={profile.recentLogins} />
            </section>
          </>
        )}
      </div>
    </PageLayout>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (next !== confirm) {
      setMsg({ ok: false, text: '兩次輸入的新密碼不一致' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setMsg({
          ok: true,
          text: '密碼已更新。其他裝置需要用新密碼重新登入。',
        });
        setCurrent('');
        setNext('');
        setConfirm('');
      } else {
        setMsg({ ok: false, text: data.error ?? '修改失敗' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className='mt-12 border border-cinema-line bg-cinema-surface p-6 sm:p-8'>
      <KeyRound className='h-6 w-6 text-cinema-accent' />
      <h2 className='mt-4 font-display text-2xl font-black uppercase tracking-tight'>
        修改密碼
      </h2>
      <form onSubmit={submit} className='mt-6 grid gap-5 sm:grid-cols-3'>
        <label className={label}>
          目前密碼
          <input
            type='password'
            autoComplete='current-password'
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className={field}
          />
        </label>
        <label className={label}>
          新密碼（至少 8 字）
          <input
            type='password'
            autoComplete='new-password'
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className={field}
          />
        </label>
        <label className={label}>
          再輸入一次
          <input
            type='password'
            autoComplete='new-password'
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={field}
          />
        </label>
        <div className='sm:col-span-3 flex flex-wrap items-center gap-4'>
          <button
            type='submit'
            disabled={busy || !current || next.length < 8 || !confirm}
            className={primaryBtn}
          >
            {busy ? '處理中…' : '更新密碼'}
          </button>
          {msg && (
            <p
              role={msg.ok ? 'status' : 'alert'}
              className={`text-sm ${
                msg.ok ? 'text-cinema-ok' : 'text-cinema-bad'
              }`}
            >
              <Zh>{msg.text}</Zh>
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
