/** Display helpers for the account screens (zh-Hant). */

export function formatTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** "Chrome · macOS" from a user agent; the raw string stays in the title. */
export function shortUserAgent(ua: string): string {
  if (!ua) return '未知裝置';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
    ? 'Opera'
    : /Chrome\//.test(ua)
    ? 'Chrome'
    : /Firefox\//.test(ua)
    ? 'Firefox'
    : /Safari\//.test(ua)
    ? 'Safari'
    : '';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua)
    ? 'macOS'
    : /Windows/.test(ua)
    ? 'Windows'
    : /Linux/.test(ua)
    ? 'Linux'
    : '';
  const parts = [browser, os].filter(Boolean);
  return parts.length ? parts.join(' · ') : ua.slice(0, 40);
}

export const LOGIN_REASON: Record<string, string> = {
  ok: '登入成功',
  invite: '邀請註冊',
  bad_password: '密碼錯誤',
  locked: '暫時鎖定',
  disabled: '帳號已停用',
};

export const ROLE_LABEL: Record<string, string> = {
  owner: '站長',
  admin: '管理員',
  user: '成員',
};
