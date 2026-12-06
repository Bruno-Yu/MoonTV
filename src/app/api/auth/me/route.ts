import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie, verifySignature } from '@/lib/auth';
import { getConfig } from '@/lib/config';

export const runtime = 'edge';

// 此路径不经过 middleware 的登录检查，所以必须自己验证 cookie 签名，
// 规则与 middleware 相同；否则伪造的 cookie 可以查询任意用户的角色。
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

  // 数据库模式：签名 = HMAC(username, PASSWORD)
  const username = authInfo.username;
  if (
    !username ||
    !(await verifySignature(username, authInfo.signature, password || ''))
  ) {
    return NextResponse.json({ authenticated: false });
  }

  // 检查是否为站长
  if (username === process.env.USERNAME) {
    return NextResponse.json({ authenticated: true, username, role: 'owner' });
  }

  // 查询 config 中的用户角色
  try {
    const config = getConfig();
    const user = config.UserConfig.Users.find((u) => u.username === username);
    const role = user?.role || 'user';
    return NextResponse.json({ authenticated: true, username, role });
  } catch {
    return NextResponse.json({ authenticated: true, username, role: 'user' });
  }
}
