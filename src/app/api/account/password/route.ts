/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAccountStore } from '@/lib/account.store';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/account-policy';
import { getClientIp } from '@/lib/client-ip';
import { db } from '@/lib/db';
import { ipKey, userKey } from '@/lib/login-throttle';
import {
  cookieMaxAge,
  createSessionCookie,
  sessionCookieOptions,
} from '@/lib/session';

export const runtime = 'edge';

/**
 * POST { currentPassword, newPassword }
 * 需要目前密码；错误次数计入登录锁定。成功后其他装置的 session 全部失效，
 * 这台装置换发新 cookie 继续登录。
 */
export async function POST(request: NextRequest) {
  try {
    const store = getAccountStore();
    const caller = await resolveCaller(request, { fresh: true });
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!store) {
      return NextResponse.json(
        { error: '修改密码需要 Cloudflare D1 存储' },
        { status: 400 }
      );
    }
    if (caller.role === 'owner') {
      return NextResponse.json(
        { error: '站长密码由环境变量 PASSWORD 设定，请在 Cloudflare 修改' },
        { status: 400 }
      );
    }
    const { currentPassword, newPassword } = (await request.json()) as Record<
      string,
      unknown
    >;
    if (
      typeof currentPassword !== 'string' ||
      !currentPassword ||
      currentPassword.length > MAX_PASSWORD_LENGTH
    ) {
      return NextResponse.json({ error: '请输入目前的密码' }, { status: 400 });
    }
    if (
      typeof newPassword !== 'string' ||
      newPassword.length < MIN_PASSWORD_LENGTH ||
      newPassword.length > MAX_PASSWORD_LENGTH
    ) {
      return NextResponse.json(
        {
          error: `新密码需为 ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} 个字符`,
        },
        { status: 400 }
      );
    }
    if (newPassword === currentPassword) {
      return NextResponse.json(
        { error: '新密码不能与目前密码相同' },
        { status: 400 }
      );
    }

    const ip = getClientIp(request);
    const keys = [userKey(caller.username, ip), ipKey(ip)];
    const wait = await store.lockedFor(keys);
    if (wait > 0) {
      return NextResponse.json(
        {
          error: `失败次数过多，请 ${Math.max(
            1,
            Math.ceil(wait / 60)
          )} 分钟后再试。`,
        },
        { status: 429, headers: { 'Retry-After': String(wait) } }
      );
    }
    if (!(await db.verifyUser(caller.username, currentPassword))) {
      await store.recordFailure(keys);
      return NextResponse.json({ error: '目前的密码不正确' }, { status: 403 });
    }

    await store.setPassword(caller.username, newPassword);
    const state = await store.getSessionState(caller.username, true);
    const response = NextResponse.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    const value = await createSessionCookie(
      caller.username,
      state!.sessionVersion
    );
    response.cookies.set(
      'auth',
      value,
      sessionCookieOptions(cookieMaxAge(value))
    );
    return response;
  } catch (err) {
    console.error('password change failed:', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
