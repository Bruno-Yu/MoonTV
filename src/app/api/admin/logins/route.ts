/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAccountStore } from '@/lib/account.store';
import { authorizeGlobal } from '@/lib/account-policy';

export const runtime = 'edge';

/** GET ?username=&limit= ：全站登录历史（仅站长） */
export async function GET(request: NextRequest) {
  try {
    const store = getAccountStore();
    if (!store) {
      return NextResponse.json(
        { error: '登录历史需要 Cloudflare D1 存储' },
        { status: 400 }
      );
    }
    const caller = await resolveCaller(request, { fresh: true });
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const d = authorizeGlobal(caller.role, 'viewAllLogins');
    if (!d.ok) {
      return NextResponse.json(
        { error: '仅站长可查看全站登录历史' },
        { status: 403 }
      );
    }
    const params = new URL(request.url).searchParams;
    const events = await store.listLogins({
      username: params.get('username') || undefined,
      limit: Number(params.get('limit')) || 100,
    });
    return NextResponse.json(
      { events },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('logins GET failed:', err);
    return NextResponse.json({ error: '读取登录历史失败' }, { status: 500 });
  }
}
