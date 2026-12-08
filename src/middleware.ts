/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie, verifySignature } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  authenticate,
  AuthenticatedUser,
  cookieMaxAge,
  sessionCookieOptions,
} from '@/lib/session';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const ip = getClientIp(request);

  // 登录接口单独处理：速率限制（5 req/60s/IP），然后放行
  if (pathname === '/api/login') {
    const result = checkRateLimit(`${ip}:login`, 5, 60_000);
    if (!result.ok) {
      return tooManyRequests(result.retryAfter);
    }
    return NextResponse.next();
  }

  // 邀请注册接口：公开（凭 token），速率限制 10 req/60s/IP
  if (matchesPath(pathname, '/api/invite')) {
    const result = checkRateLimit(`${ip}:invite`, 10, 60_000);
    if (!result.ok) {
      return tooManyRequests(result.retryAfter);
    }
    return NextResponse.next();
  }

  // 邀请链接 /invite/<token> → 静态页 /invite（token 由页面从网址读取）
  if (pathname.startsWith('/invite/')) {
    return NextResponse.rewrite(new URL('/invite', request.url));
  }

  // 跳过不需要认证的路径
  if (shouldSkipAuth(pathname)) {
    // 公开 API 路径：速率限制 + API Token 验证
    if (isPublicApiPath(pathname)) {
      const result = checkRateLimit(`${ip}:public-api`, 60, 60_000);
      if (!result.ok) {
        return tooManyRequests(result.retryAfter);
      }

      // API Token 验证（仅在 API_SECRET 已配置时生效）
      const apiSecret = process.env.API_SECRET;
      if (apiSecret) {
        const tokenHeader = request.headers.get('X-API-Token');
        if (!tokenHeader || !(await verifyApiToken(tokenHeader, apiSecret))) {
          return unauthorized();
        }
      }
    }
    return NextResponse.next();
  }

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';

  // 如果没有设置密码，直接放行
  if (storageType === 'localstorage' && !process.env.PASSWORD) {
    return NextResponse.next();
  }

  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo) {
    return redirectToLogin(request, pathname);
  }

  // localstorage 模式：验证 HMAC 签名（cookie 中存 signature，不再存明文密码）
  if (storageType === 'localstorage') {
    if (!authInfo.signature || !process.env.PASSWORD) {
      return redirectToLogin(request, pathname);
    }
    const isValid = await verifySignature(
      process.env.PASSWORD,
      authInfo.signature,
      process.env.PASSWORD
    );
    if (!isValid) {
      return redirectToLogin(request, pathname);
    }
    return NextResponse.next();
  }

  // 数据库模式：签名 + 过期 + (D1) 账号状态与 session 版本
  let user: AuthenticatedUser | null;
  try {
    user = await authenticate(request);
  } catch (err) {
    console.error('session check failed:', err);
    return new NextResponse(JSON.stringify({ error: 'Service unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '5' },
    });
  }
  if (!user) {
    return redirectToLogin(request, pathname);
  }

  // Admin 速率限制（60 req/60s/IP）。只有已登入的站长/管理员会走到这里；
  // 帐号管理页每次载入要 3 个请求、每个操作后重新载入，10/min 会挡到正常使用。
  if (matchesPath(pathname, '/api/admin')) {
    const result = checkRateLimit(`${ip}:admin`, 60, 60_000);
    if (!result.ok) {
      return tooManyRequests(result.retryAfter);
    }
  }

  const response = NextResponse.next();
  if (user.renewedCookie) {
    // Sliding renewal: extend the idle lifetime of an active session.
    response.cookies.set(
      'auth',
      user.renewedCookie,
      sessionCookieOptions(cookieMaxAge(user.renewedCookie))
    );
  }
  return response;
}

// ---- 辅助函数 ----

function tooManyRequests(retryAfter: number): NextResponse {
  return new NextResponse(JSON.stringify({ error: 'Too many requests' }), {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      'Retry-After': String(retryAfter),
    },
  });
}

function unauthorized(): NextResponse {
  return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

// 验证 API Token（HMAC-SHA256，±5 分钟窗口）
async function verifyApiToken(token: string, secret: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 60_000);
  for (let offset = -5; offset <= 5; offset++) {
    const expected = await generateHmac(String(now + offset), secret);
    if (expected === token) return true;
  }
  return false;
}

async function generateHmac(data: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function redirectToLogin(request: NextRequest, pathname: string): NextResponse {
  // API routes must not redirect (307 preserves POST → /login has no POST handler → 405).
  // Return 401 JSON so clients can handle it properly.
  if (pathname.startsWith('/api/')) {
    return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const loginUrl = new URL('/login', request.url);
  const fullUrl = `${pathname}${request.nextUrl.search}`;
  loginUrl.searchParams.set('redirect', fullUrl);
  return NextResponse.redirect(loginUrl);
}

/**
 * 整段路徑比對：'/api/search' 只符合 '/api/search' 與 '/api/search/...'，
 * 不會符合 '/api/searchhistory'。以 '/' 結尾的項目（如 '/icons/'）視為目錄前綴。
 */
function matchesPath(pathname: string, base: string): boolean {
  if (base.endsWith('/')) return pathname.startsWith(base);
  return pathname === base || pathname.startsWith(base + '/');
}

function isPublicApiPath(pathname: string): boolean {
  return ['/api/search', '/api/detail', '/api/douban', '/api/image-proxy'].some(
    (p) => matchesPath(pathname, p)
  );
}

function shouldSkipAuth(pathname: string): boolean {
  const skipPaths = [
    '/login',
    '/invite',
    '/api/register',
    '/api/logout',
    '/api/server-config',
    '/api/auth/me',
    '/_next',
    '/favicon.ico',
    '/robots.txt',
    '/manifest.json',
    '/sw.js',
    '/offline.html',
    '/icons/',
    '/logo.png',
    '/screenshot.png',
    '/api/detail',
    '/api/search',
    '/api/search/one',
    '/api/search/resources',
    '/api/image-proxy',
    '/api/douban',
  ];
  return skipPaths.some((path) => matchesPath(pathname, path));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
