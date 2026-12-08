/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAccountStore } from '@/lib/account.store';

export const runtime = 'edge';

/** GET：自己的账号资料与最近 10 次登录 */
export async function GET(request: NextRequest) {
  try {
    const caller = await resolveCaller(request);
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const store = getAccountStore();
    const user = store ? await store.getUser(caller.username) : null;
    const recentLogins = store
      ? await store.listLogins({
          username: caller.username,
          limit: 10,
          // a deleted account's history must not show up for a new account
          // that later takes the same name
          since: user?.createdAt ?? undefined,
        })
      : [];
    return NextResponse.json(
      {
        username: caller.username,
        role: caller.role,
        createdAt: user?.createdAt ?? null,
        lastLoginAt: user?.lastLoginAt ?? null,
        // 站长密码由环境变量设定，不能在这里修改
        canChangePassword: !!store && caller.role !== 'owner',
        recentLogins,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('account GET failed:', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
