'use client';

import {
  Copy,
  LoaderCircle,
  ShieldCheck,
  Ticket,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { formatTime, ROLE_LABEL } from '@/lib/account-format';
import { authorizeTarget, TargetAction } from '@/lib/account-policy';
import { toDisplayZh, Zh } from '@/lib/zh-display';

import LoginTable, { LoginEvent } from '@/components/LoginTable';
import PageLayout from '@/components/PageLayout';

type Role = 'owner' | 'admin' | 'user';

interface Account {
  username: string;
  role: Role;
  disabled: boolean;
  createdAt: number | null;
  lastLoginAt: number | null;
}

interface Invite {
  id: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  note: string;
  usedBy: string | null;
  status: 'active' | 'used' | 'expired' | 'revoked';
}

interface Confirm {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<void>;
}

const INVITE_STATUS: Record<Invite['status'], string> = {
  active: '可使用',
  used: '已使用',
  expired: '已過期',
  revoked: '已撤銷',
};

const field =
  'mt-2 h-11 w-full border border-cinema-line bg-cinema-bg px-3 text-cinema-text placeholder:text-cinema-faint focus:border-cinema-accent focus:outline-none focus:ring-1 focus:ring-cinema-accent';
const label =
  'block font-mono text-[10px] uppercase tracking-widest text-cinema-muted';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 bg-cinema-accent px-5 py-3 font-mono text-xs font-bold uppercase tracking-widest text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40';
const smallBtn =
  'border border-cinema-line-strong px-2.5 py-1.5 text-xs text-cinema-muted transition hover:border-cinema-accent hover:text-cinema-text';
const dangerBtn =
  'border border-cinema-bad/60 px-2.5 py-1.5 text-xs text-cinema-bad transition hover:bg-cinema-bad hover:text-black';

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(toDisplayZh(data.error ?? `HTTP ${res.status}`));
  return data;
}

export default function AdminPage() {
  const [me, setMe] = useState<{ username: string; role: Role } | null>(null);
  const [users, setUsers] = useState<Account[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [logins, setLogins] = useState<LoginEvent[]>([]);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(
    null
  );

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/user');
    if (res.status === 401) {
      window.location.href = '/login?redirect=/admin';
      return;
    }
    if (res.status === 429) {
      setNotice({
        ok: false,
        text: `操作太頻繁，請 ${
          res.headers.get('Retry-After') ?? '60'
        } 秒後重新整理。`,
      });
      return;
    }
    if (!res.ok) {
      setDenied(true);
      return;
    }
    const data = await res.json();
    setMe({ username: data.me, role: data.role });
    setUsers(data.users);
    const inv = await fetch('/api/admin/invites');
    if (inv.ok) setInvites((await inv.json()).invites);
    if (data.role === 'owner') {
      const lg = await fetch('/api/admin/logins?limit=100');
      if (lg.ok) setLogins((await lg.json()).events);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (text: string, fn: () => Promise<void>) => {
    setNotice(null);
    try {
      await fn();
      setNotice({ ok: true, text });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
    await load();
  };

  const userAction = (u: Account, action: string, done: string) =>
    act(done, async () => {
      const r = await postJson('/api/admin/user', {
        action,
        targetUsername: u.username,
      });
      if (r.password) {
        setSecret({ title: `${u.username} 的新密碼`, value: r.password });
      }
    });

  if (denied) {
    return (
      <PageLayout activePath='/account'>
        <div className='mx-auto max-w-3xl px-4 py-16 sm:px-8'>
          <h1 className='font-display text-4xl font-black uppercase'>
            帳號管理
          </h1>
          <p className='mt-4 text-cinema-muted'>
            只有站長與管理員可以使用這個頁面。
          </p>
          <Link
            href='/account'
            className='mt-6 inline-block text-cinema-accent underline'
          >
            回到我的帳號
          </Link>
        </div>
      </PageLayout>
    );
  }

  if (!me) {
    return (
      <PageLayout activePath='/account'>
        {notice ? (
          <p role='alert' className='px-8 py-16 text-cinema-bad'>
            {notice.text}
          </p>
        ) : (
          <p className='flex items-center gap-2 px-8 py-16 text-cinema-muted'>
            <LoaderCircle className='h-4 w-4 animate-spin' /> 載入中…
          </p>
        )}
      </PageLayout>
    );
  }

  const can = (u: Account, a: TargetAction) =>
    authorizeTarget(me, { username: u.username, role: u.role }, a).ok;

  return (
    <PageLayout activePath='/account'>
      <div className='mx-auto max-w-6xl px-4 py-10 sm:px-8'>
        <p className='font-mono text-[11px] uppercase tracking-[0.3em] text-cinema-accent'>
          Box office
        </p>
        <div className='mt-3 flex flex-wrap items-end justify-between gap-4'>
          <h1 className='font-display text-5xl font-black uppercase tracking-tight'>
            帳號管理
          </h1>
          <p className='inline-flex items-center gap-2 border border-cinema-line px-3 py-1.5 text-sm text-cinema-muted'>
            <ShieldCheck className='h-4 w-4 text-cinema-accent' />
            {me.username} · {ROLE_LABEL[me.role]}
          </p>
        </div>

        {notice && (
          <p
            role={notice.ok ? 'status' : 'alert'}
            className={`mt-6 border px-4 py-3 text-sm ${
              notice.ok
                ? 'border-cinema-ok/50 text-cinema-ok'
                : 'border-cinema-bad/60 text-cinema-bad'
            }`}
          >
            <Zh>{notice.text}</Zh>
          </p>
        )}

        <InviteSection invites={invites} onChange={act} onCreated={setSecret} />

        <section className='mt-12'>
          <h2 className='font-display text-2xl font-black uppercase tracking-tight'>
            使用者
          </h2>
          <div className='mt-4 overflow-x-auto border border-cinema-line'>
            <table className='w-full min-w-[820px] text-left text-sm'>
              <thead className='bg-cinema-surface font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
                <tr>
                  <th className='px-4 py-3'>使用者</th>
                  <th className='px-4 py-3'>身分</th>
                  <th className='px-4 py-3'>狀態</th>
                  <th className='px-4 py-3'>加入</th>
                  <th className='px-4 py-3'>上次登入</th>
                  <th className='px-4 py-3'>操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr
                    key={u.username}
                    className='border-t border-cinema-line align-top'
                    data-user={u.username}
                  >
                    <td className='px-4 py-3 font-semibold'>
                      {u.username}
                      {u.username === me.username && (
                        <span className='ml-2 text-xs text-cinema-faint'>
                          （你）
                        </span>
                      )}
                    </td>
                    <td className='px-4 py-3'>{ROLE_LABEL[u.role]}</td>
                    <td className='px-4 py-3'>
                      {u.disabled ? (
                        <span className='text-cinema-bad'>已停用</span>
                      ) : (
                        <span className='text-cinema-ok'>正常</span>
                      )}
                    </td>
                    <td className='whitespace-nowrap px-4 py-3 font-mono text-xs'>
                      {formatTime(u.createdAt)}
                    </td>
                    <td className='whitespace-nowrap px-4 py-3 font-mono text-xs'>
                      {formatTime(u.lastLoginAt)}
                    </td>
                    <td className='px-4 py-3'>
                      <div className='flex flex-wrap gap-1.5'>
                        {can(u, 'resetPassword') && (
                          <button
                            type='button'
                            className={smallBtn}
                            onClick={() =>
                              setConfirm({
                                title: `重設 ${u.username} 的密碼？`,
                                body: '會產生一組新密碼（只顯示一次），舊密碼與所有登入中的裝置立即失效。',
                                confirmLabel: '重設密碼',
                                run: () =>
                                  userAction(
                                    u,
                                    'resetPassword',
                                    `已重設 ${u.username} 的密碼`
                                  ),
                              })
                            }
                          >
                            重設密碼
                          </button>
                        )}
                        {can(u, 'disable') &&
                          (u.disabled ? (
                            <button
                              type='button'
                              className={smallBtn}
                              onClick={() =>
                                userAction(u, 'unban', `已啟用 ${u.username}`)
                              }
                            >
                              啟用
                            </button>
                          ) : (
                            <button
                              type='button'
                              className={smallBtn}
                              onClick={() =>
                                setConfirm({
                                  title: `停用 ${u.username}？`,
                                  body: '對方會立刻被登出，也無法再登入；資料保留，之後可以再啟用。',
                                  confirmLabel: '停用',
                                  danger: true,
                                  run: () =>
                                    userAction(
                                      u,
                                      'ban',
                                      `已停用 ${u.username}`
                                    ),
                                })
                              }
                            >
                              停用
                            </button>
                          ))}
                        {can(u, 'forceSignOut') && (
                          <button
                            type='button'
                            className={smallBtn}
                            onClick={() =>
                              userAction(
                                u,
                                'forceSignOut',
                                `已讓 ${u.username} 在所有裝置登出`
                              )
                            }
                          >
                            強制登出
                          </button>
                        )}
                        {can(u, 'promote') && u.role === 'user' && (
                          <button
                            type='button'
                            className={smallBtn}
                            onClick={() =>
                              userAction(
                                u,
                                'setAdmin',
                                `${u.username} 已設為管理員`
                              )
                            }
                          >
                            設為管理員
                          </button>
                        )}
                        {can(u, 'demote') && u.role === 'admin' && (
                          <button
                            type='button'
                            className={smallBtn}
                            onClick={() =>
                              userAction(
                                u,
                                'cancelAdmin',
                                `${u.username} 已取消管理員`
                              )
                            }
                          >
                            取消管理員
                          </button>
                        )}
                        {can(u, 'delete') && (
                          <button
                            type='button'
                            className={dangerBtn}
                            onClick={() =>
                              setConfirm({
                                title: `刪除 ${u.username}？`,
                                body: '會永久刪除這個帳號，以及它的播放紀錄、收藏與搜尋紀錄，無法復原。登入紀錄保留到 90 天後自動清除。只想暫停使用的話，請改用「停用」。',
                                confirmLabel: '永久刪除',
                                danger: true,
                                run: () =>
                                  userAction(
                                    u,
                                    'delete',
                                    `已刪除 ${u.username}`
                                  ),
                              })
                            }
                          >
                            刪除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <AddUserSection onChange={act} />

        {me.role === 'owner' && (
          <section className='mt-12'>
            <h2 className='font-display text-2xl font-black uppercase tracking-tight'>
              登入紀錄
            </h2>
            <p className='mt-1 text-sm text-cinema-muted'>
              全站最近 100 筆（保留 90 天）。只有站長看得到。
            </p>
            <LoginTable events={logins} showUser />
          </section>
        )}
      </div>

      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(null)}>
          <p className='text-sm leading-6 text-cinema-muted'>{confirm.body}</p>
          <div className='mt-6 flex justify-end gap-3'>
            <button
              type='button'
              className={smallBtn}
              onClick={() => setConfirm(null)}
            >
              取消
            </button>
            <button
              type='button'
              className={confirm.danger ? dangerBtn : smallBtn}
              onClick={async () => {
                const c = confirm;
                setConfirm(null);
                await c.run();
              }}
            >
              {confirm.confirmLabel}
            </button>
          </div>
        </Dialog>
      )}

      {secret && (
        <Dialog title={secret.title} onClose={() => setSecret(null)}>
          <p className='text-sm text-cinema-muted'>
            只會顯示這一次，請現在複製並用私訊傳給對方。
          </p>
          <SecretBox value={secret.value} />
          <div className='mt-6 flex justify-end'>
            <button
              type='button'
              className={smallBtn}
              onClick={() => setSecret(null)}
            >
              我已複製，關閉
            </button>
          </div>
        </Dialog>
      )}
    </PageLayout>
  );
}

function InviteSection({
  invites,
  onChange,
  onCreated,
}: {
  invites: Invite[];
  onChange: (text: string, fn: () => Promise<void>) => Promise<void>;
  onCreated: (s: { title: string; value: string }) => void;
}) {
  const [note, setNote] = useState('');
  const [days, setDays] = useState(7);

  const create = () =>
    onChange('已建立邀請連結', async () => {
      const r = await postJson('/api/admin/invites', {
        action: 'create',
        note,
        days,
      });
      setNote('');
      onCreated({
        title: `邀請連結（${formatTime(r.expiresAt)} 前有效，限用一次）`,
        value: r.url,
      });
    });

  return (
    <section className='mt-10 border border-cinema-line bg-cinema-surface p-6 sm:p-8'>
      <Ticket className='h-6 w-6 text-cinema-accent' />
      <h2 className='mt-4 font-display text-2xl font-black uppercase tracking-tight'>
        邀請朋友
      </h2>
      <p className='mt-1 text-sm text-cinema-muted'>
        先在 Cloudflare Access 加入對方的
        Email，再把邀請連結傳給他。連結只能用一次，過期或撤銷後失效。
      </p>
      <div className='mt-6 grid gap-4 sm:grid-cols-[1fr_160px_auto] sm:items-end'>
        <label className={label}>
          備註（給誰）
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={100}
            placeholder='例如：小美'
            className={field}
          />
        </label>
        <label className={label}>
          有效期限
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className={field}
          >
            {[1, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} 天
              </option>
            ))}
          </select>
        </label>
        <button type='button' className={primaryBtn} onClick={create}>
          建立邀請連結
        </button>
      </div>

      {invites.length > 0 && (
        <div className='mt-6 overflow-x-auto border border-cinema-line'>
          <table className='w-full min-w-[640px] text-left text-sm'>
            <thead className='bg-cinema-raised font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
              <tr>
                <th className='px-4 py-3'>備註</th>
                <th className='px-4 py-3'>建立者</th>
                <th className='px-4 py-3'>建立</th>
                <th className='px-4 py-3'>到期</th>
                <th className='px-4 py-3'>狀態</th>
                <th className='px-4 py-3'></th>
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.id} className='border-t border-cinema-line'>
                  <td className='px-4 py-3'>{i.note || '—'}</td>
                  <td className='px-4 py-3'>{i.createdBy}</td>
                  <td className='whitespace-nowrap px-4 py-3 font-mono text-xs'>
                    {formatTime(i.createdAt)}
                  </td>
                  <td className='whitespace-nowrap px-4 py-3 font-mono text-xs'>
                    {formatTime(i.expiresAt)}
                  </td>
                  <td className='px-4 py-3'>
                    {INVITE_STATUS[i.status]}
                    {i.usedBy && (
                      <span className='text-cinema-muted'>（{i.usedBy}）</span>
                    )}
                  </td>
                  <td className='px-4 py-3 text-right'>
                    {i.status === 'active' && (
                      <button
                        type='button'
                        className={dangerBtn}
                        onClick={() =>
                          onChange(
                            '已撤銷邀請',
                            async () =>
                              void (await postJson('/api/admin/invites', {
                                action: 'revoke',
                                id: i.id,
                              }))
                          )
                        }
                      >
                        撤銷
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AddUserSection({
  onChange,
}: {
  onChange: (text: string, fn: () => Promise<void>) => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const add = () =>
    onChange(`已新增 ${username}`, async () => {
      await postJson('/api/admin/user', {
        action: 'add',
        targetUsername: username,
        targetPassword: password,
      });
      setUsername('');
      setPassword('');
    });
  return (
    <section className='mt-12 border border-cinema-line p-6 sm:p-8'>
      <UserPlus className='h-6 w-6 text-cinema-accent' />
      <h2 className='mt-4 font-display text-2xl font-black uppercase tracking-tight'>
        直接新增使用者
      </h2>
      <p className='mt-1 text-sm text-cinema-muted'>
        通常用邀請連結就好；需要代設帳號時才用這裡，密碼請私下告訴對方並請他登入後修改。
      </p>
      <div className='mt-6 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end'>
        <label className={label}>
          使用者名稱
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={field}
          />
        </label>
        <label className={label}>
          初始密碼（至少 8 字）
          <input
            type='password'
            autoComplete='new-password'
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>
        <button
          type='button'
          className={primaryBtn}
          disabled={!username || password.length < 8}
          onClick={add}
        >
          新增
        </button>
      </div>
    </section>
  );
}

function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className='fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4'
      role='dialog'
      aria-modal='true'
      aria-label={title}
    >
      <div className='w-full max-w-lg border border-cinema-line-strong bg-cinema-surface p-6 shadow-2xl'>
        <h3 className='font-display text-xl font-black'>{title}</h3>
        <div className='mt-3'>{children}</div>
      </div>
    </div>
  );
}

function SecretBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className='mt-4 flex items-stretch gap-2'>
      <code
        data-testid='secret'
        className='flex-1 break-all border border-cinema-accent/60 bg-cinema-bg px-3 py-2.5 font-mono text-sm text-cinema-accent'
      >
        {value}
      </code>
      <button
        type='button'
        className={smallBtn}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        <Copy className='inline h-4 w-4' /> {copied ? '已複製' : '複製'}
      </button>
    </div>
  );
}
