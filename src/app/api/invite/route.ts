/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { looksLikeOwner, validateNewAccount } from '@/lib/account-policy';
import { getAccountStore } from '@/lib/account.store';
import { getClientIp } from '@/lib/client-ip';
import {
  cookieMaxAge,
  createSessionCookie,
  sessionCookieOptions,
} from '@/lib/session';

export const runtime = 'edge';

// 公开路径（不需要登录）：持有有效邀请 token 的人才能建立账号。
// token 为 256 bit 随机值，数据库只存其 SHA-256。token 只放在 POST body，
// 不放 query string（避免进入存取日志）；页面网址 /invite/<token> 本身会出现在
// 浏览器历史，但 token 只能用一次。
// D1 模式下账号以 users 表为准，这里不写 admin_config。

const NO_STORE = { 'Cache-Control': 'no-store' };
const INVALID = '邀请链接无效、已过期、已使用或已撤销';

function unavailable() {
  return NextResponse.json(
    { error: '邀请功能需要 Cloudflare D1 存储' },
    { status: 400 }
  );
}

/**
 * POST { action: 'status', token } → { status: active|used|expired|revoked|invalid, expiresAt? }
 * POST { token, username, password } → 建立账号并登录
 */
export async function POST(request: NextRequest) {
  const store = getAccountStore();
  if (!store) return unavailable();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { token, username, password } = body;
    if (typeof token !== 'string' || !token || token.length > 128) {
      if (body.action === 'status') {
        return NextResponse.json({ status: 'invalid' }, { headers: NO_STORE });
      }
      return NextResponse.json({ error: '邀请链接无效' }, { status: 400 });
    }

    if (body.action === 'status') {
      const r = await store.inviteStatusByToken(token);
      return NextResponse.json(
        r ? { status: r.status, expiresAt: r.expiresAt } : { status: 'invalid' },
        { headers: NO_STORE }
      );
    }

    const invalid = validateNewAccount(username, password);
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }
    const name = username as string;

    const invite = await store.inviteStatusByToken(token);
    if (!invite || invite.status !== 'active') {
      return NextResponse.json(
        { error: INVALID, status: invite?.status ?? 'invalid' },
        { status: 410 }
      );
    }
    if (looksLikeOwner(name)) {
      return NextResponse.json({ error: '用户名已被使用' }, { status: 409 });
    }

    const result = await store.redeemInvite(token, name, password as string);
    if (result === 'taken') {
      return NextResponse.json({ error: '用户名已被使用' }, { status: 409 });
    }
    if (result === 'invalid') {
      return NextResponse.json({ error: INVALID }, { status: 410 });
    }

    await store.touchLogin(name);
    await store.recordLogin({
      username: name,
      at: Date.now(),
      success: true,
      reason: 'invite',
      ip: getClientIp(request),
      userAgent: request.headers.get('user-agent') ?? '',
    });

    const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
    const value = await createSessionCookie(name, 0);
    response.cookies.set(
      'auth',
      value,
      sessionCookieOptions(cookieMaxAge(value))
    );
    return response;
  } catch (err) {
    console.error('invite POST failed:', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
