/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { getAccountStore } from '@/lib/account.store';
import { MIN_PASSWORD_LENGTH, USERNAME_RE } from '@/lib/account-policy';
import { getClientIp } from '@/lib/client-ip';
import { getConfig } from '@/lib/config';
import { getStorage } from '@/lib/db';
import {
  cookieMaxAge,
  createSessionCookie,
  sessionCookieOptions,
} from '@/lib/session';

export const runtime = 'edge';

// 公开路径（不需要登录）：持有有效邀请 token 的人才能建立账号。
// token 为 256 bit 随机值，数据库只存其 SHA-256。

const NO_STORE = { 'Cache-Control': 'no-store' };

function unavailable() {
  return NextResponse.json(
    { error: '邀请功能需要 Cloudflare D1 存储' },
    { status: 400 }
  );
}

/** GET ?token= → { status: active|used|expired|revoked|invalid, expiresAt? } */
export async function GET(request: NextRequest) {
  const store = getAccountStore();
  if (!store) return unavailable();
  try {
    const token = new URL(request.url).searchParams.get('token') || '';
    const r = token ? await store.inviteStatusByToken(token) : null;
    return NextResponse.json(
      r ? { status: r.status, expiresAt: r.expiresAt } : { status: 'invalid' },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error('invite GET failed:', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

/** POST { token, username, password } → 建立账号并登录 */
export async function POST(request: NextRequest) {
  const store = getAccountStore();
  if (!store) return unavailable();
  try {
    const { token, username, password } = (await request.json()) as Record<
      string,
      unknown
    >;
    if (typeof token !== 'string' || !token) {
      return NextResponse.json({ error: '邀请链接无效' }, { status: 400 });
    }
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return NextResponse.json(
        { error: '用户名需为 2–32 个字，只能包含文字、数字、_ . -' },
        { status: 400 }
      );
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `密码至少 ${MIN_PASSWORD_LENGTH} 个字符` },
        { status: 400 }
      );
    }

    const invite = await store.inviteStatusByToken(token);
    if (!invite || invite.status !== 'active') {
      return NextResponse.json(
        {
          error: '邀请链接无效、已过期、已使用或已撤销',
          status: invite?.status ?? 'invalid',
        },
        { status: 410 }
      );
    }
    const config = getConfig();
    if (
      username === process.env.USERNAME ||
      config.UserConfig.Users.some((u) => u.username === username)
    ) {
      return NextResponse.json({ error: '用户名已被使用' }, { status: 409 });
    }

    const result = await store.redeemInvite(token, username, password);
    if (result === 'taken') {
      return NextResponse.json({ error: '用户名已被使用' }, { status: 409 });
    }
    if (result === 'invalid') {
      return NextResponse.json(
        { error: '邀请链接无效、已过期、已使用或已撤销' },
        { status: 410 }
      );
    }

    // admin_config 副本（旧画面使用）
    config.UserConfig.Users.push({ username, role: 'user' });
    await getStorage().setAdminConfig(config);

    await store.touchLogin(username);
    await store.recordLogin({
      username,
      at: Date.now(),
      success: true,
      reason: 'invite',
      ip: getClientIp(request),
      userAgent: request.headers.get('user-agent') ?? '',
    });

    const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
    const value = await createSessionCookie(username, 0);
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
