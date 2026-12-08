/* eslint-disable no-console,@typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';

import { getAccountStore } from '@/lib/account.store';
import { getClientIp } from '@/lib/client-ip';
import { ensureConfigLoaded, getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { ipKey, userKey } from '@/lib/login-throttle';
import {
  MAX_LOGIN_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
} from '@/lib/account-policy';
import { constantTimeEqualStr, dummyPasswordWork } from '@/lib/password';
import {
  cookieMaxAge,
  createSessionCookie,
  sessionCookieOptions,
} from '@/lib/session';

export const runtime = 'edge';

const STORAGE_TYPE =
  (process.env.NEXT_PUBLIC_STORAGE_TYPE as string | undefined) ||
  'localstorage';

// 生成 HMAC-SHA256 十六进制签名
async function generateSignature(
  data: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// localStorage 模式的认证 Cookie：存 HMAC 签名，不存明文密码
async function generateAuthCookie(password: string): Promise<string> {
  const authData: any = {
    signature: await generateSignature(password, password),
    timestamp: Date.now(),
  };
  return encodeURIComponent(JSON.stringify(authData));
}

// 数据库模式：带 session 版本与过期时间的签名 cookie（见 lib/session.ts）
async function sessionResponse(
  username: string,
  sessionVersion: number
): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true });
  const value = await createSessionCookie(username, sessionVersion);
  response.cookies.set(
    'auth',
    value,
    sessionCookieOptions(cookieMaxAge(value))
  );
  return response;
}

function lockedOut(seconds: number): NextResponse {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return NextResponse.json(
    { error: `登入失敗次數過多，請 ${minutes} 分鐘後再試。` },
    { status: 429, headers: { 'Retry-After': String(seconds) } }
  );
}

// 设置安全 Cookie 的公共选项
function cookieOptions(expires: Date) {
  return {
    path: '/',
    expires,
    sameSite: 'strict' as const,
    httpOnly: true,
    secure: true,
  };
}

export async function POST(req: NextRequest) {
  await ensureConfigLoaded();
  try {
    const expires = new Date();
    expires.setDate(expires.getDate() + 7);

    // localStorage 模式：仅校验固定密码
    if (STORAGE_TYPE === 'localstorage') {
      const envPassword = process.env.PASSWORD;

      if (!envPassword) {
        const response = NextResponse.json({ ok: true });
        response.cookies.set('auth', '', {
          path: '/',
          expires: new Date(0),
          sameSite: 'strict',
          httpOnly: true,
          secure: true,
        });
        return response;
      }

      const { password } = await req.json();
      if (typeof password !== 'string') {
        return NextResponse.json({ error: '密码不能为空' }, { status: 400 });
      }

      if (password !== envPassword) {
        return NextResponse.json(
          { ok: false, error: '密码错误' },
          { status: 401 }
        );
      }

      const response = NextResponse.json({ ok: true });
      const cookieValue = await generateAuthCookie(password);
      response.cookies.set('auth', cookieValue, cookieOptions(expires));
      return response;
    }

    // 数据库 / Redis 模式
    const { username, password } = await req.json();

    if (!username || typeof username !== 'string') {
      return NextResponse.json({ error: '用户名不能为空' }, { status: 400 });
    }
    if (!password || typeof password !== 'string') {
      return NextResponse.json({ error: '密码不能为空' }, { status: 400 });
    }
    if (
      username.length > MAX_LOGIN_USERNAME_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH
    ) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 400 });
    }

    const store = getAccountStore();
    const ip = getClientIp(req);
    // strict lock per (username, IP), looser cap per IP
    const keys = [userKey(username, ip), ipKey(ip)];

    // D1 模式：登录历史（成功/失败、IP、UA），保留 90 天
    const log = async (success: boolean, reason: string) => {
      if (!store) return;
      await store.recordLogin({
        username,
        at: Date.now(),
        success,
        reason,
        ip,
        userAgent: req.headers.get('user-agent') ?? '',
      });
      if (success) await store.pruneLogins();
    };

    // D1 模式：跨 isolate 的失败次数锁定（在验证密码之前）
    if (store) {
      const wait = await store.lockedFor(keys);
      if (wait > 0) {
        await log(false, 'locked');
        return lockedOut(wait);
      }
    }
    const failed = async () => {
      if (store) await store.recordFailure(keys);
      await log(false, 'bad_password');
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    };

    // 站长账号（环境变量配置），常数时间比较
    if (username === process.env.USERNAME) {
      // Same PBKDF2 cost as an account login, so timing does not single out
      // the owner's name.
      await dummyPasswordWork(password);
      const envPassword = process.env.PASSWORD || '';
      if (!envPassword || !constantTimeEqualStr(password, envPassword)) {
        return failed();
      }
      let ownerVersion = 0;
      if (store) {
        await store.clearThrottle(keys[0]);
        ownerVersion = await store.getOwnerSessionVersion(true);
      }
      await log(true, 'ok');
      return sessionResponse(username, ownerVersion);
    }

    try {
      const pass = await db.verifyUser(username, password);
      if (!pass) return failed();

      let sessionVersion = 0;
      if (store) {
        const state = await store.getSessionState(username, true);
        if (!state || state.disabled) {
          await log(false, 'disabled');
          return NextResponse.json({ error: '帳號已停用' }, { status: 403 });
        }
        sessionVersion = state.sessionVersion;
        await store.clearThrottle(keys[0]);
        await store.touchLogin(username);
        await log(true, 'ok');
      } else {
        const config = getConfig();
        const user = config.UserConfig.Users.find(
          (u) => u.username === username
        );
        if (user && user.banned) {
          return NextResponse.json({ error: '用户被封禁' }, { status: 401 });
        }
      }
      return sessionResponse(username, sessionVersion);
    } catch (err) {
      console.error('数据库验证失败', err);
      return NextResponse.json({ error: '数据库错误' }, { status: 500 });
    }
  } catch (error) {
    console.error('登录接口异常', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
