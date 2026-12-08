'use client';

import { formatTime, LOGIN_REASON, shortUserAgent } from '@/lib/account-format';

export interface LoginEvent {
  username?: string;
  at: number;
  success: boolean;
  reason: string;
  ip: string;
  userAgent: string;
}

interface LoginTableProps {
  events: LoginEvent[];
  showUser?: boolean;
}

export default function LoginTable({
  events,
  showUser = false,
}: LoginTableProps) {
  if (!events.length) {
    return <p className='mt-4 text-sm text-cinema-muted'>還沒有登入紀錄。</p>;
  }
  return (
    <div className='mt-4 overflow-x-auto border border-cinema-line'>
      <table className='w-full min-w-[560px] text-left text-sm'>
        <thead className='bg-cinema-surface font-mono text-[10px] uppercase tracking-widest text-cinema-muted'>
          <tr>
            <th className='px-4 py-3'>時間</th>
            {showUser && <th className='px-4 py-3'>使用者</th>}
            <th className='px-4 py-3'>結果</th>
            <th className='px-4 py-3'>IP</th>
            <th className='px-4 py-3'>裝置</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e, i) => (
            <tr key={`${e.at}-${i}`} className='border-t border-cinema-line'>
              <td className='whitespace-nowrap px-4 py-3 font-mono text-xs'>
                {formatTime(e.at)}
              </td>
              {showUser && <td className='px-4 py-3'>{e.username}</td>}
              <td className='px-4 py-3'>
                <span
                  className={e.success ? 'text-cinema-ok' : 'text-cinema-bad'}
                >
                  {LOGIN_REASON[e.reason] ?? (e.success ? '成功' : '失敗')}
                </span>
              </td>
              <td className='px-4 py-3 font-mono text-xs'>{e.ip || '—'}</td>
              <td className='px-4 py-3 text-cinema-muted' title={e.userAgent}>
                {shortUserAgent(e.userAgent)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
