import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAuthInfoFromCookie, verifySignature } from '@/lib/auth';

export const runtime = 'edge';

// 此路径不经过 middleware 的登录检查，所以必须自己验证 cookie 签名，
// 规则与 middleware 相同；否则伪造的 cookie 可以查询任意用户的角色。
// 停用、删除或已被强制登出的账号回报 authenticated: false。
export async function GET(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);

  if (!authInfo || !authInfo.signature) {
    return NextResponse.json({ authenticated: false });
  }

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  const password = process.env.PASSWORD;

  if (storageType === 'localstorage') {
    // localStorage 模式：签名 = HMAC(PASSWORD, PASSWORD)
    if (
      !password ||
      !(await verifySignature(password, authInfo.signature, password))
    ) {
      return NextResponse.json({ authenticated: false });
    }
    return NextResponse.json({
      authenticated: true,
      username: 'user',
      role: 'user',
    });
  }

  // 数据库模式：签名、过期、(D1) 账号状态与 session 版本，规则同 middleware
  try {
    const caller = await resolveCaller(request);
    if (!caller) return NextResponse.json({ authenticated: false });
    return NextResponse.json({
      authenticated: true,
      username: caller.username,
      role: caller.role,
    });
  } catch {
    return NextResponse.json({ authenticated: false });
  }
}
