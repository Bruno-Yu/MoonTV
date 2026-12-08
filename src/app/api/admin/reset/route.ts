/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { resetConfig } from '@/lib/config';

export const runtime = 'edge';

// POST only: a destructive reset must not be reachable by a GET (links,
// prefetch). Owner only, checked against D1 (fresh) by resolveCaller.
export async function POST(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json(
      {
        error: '不支持本地存储进行管理员配置',
      },
      { status: 400 }
    );
  }

  const caller = await resolveCaller(request, { fresh: true });
  if (!caller) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (caller.role !== 'owner') {
    return NextResponse.json({ error: '仅支持站长重置配置' }, { status: 403 });
  }

  try {
    await resetConfig();

    return NextResponse.json(
      { ok: true },
      {
        headers: {
          'Cache-Control': 'no-store', // 管理员配置不缓存
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: '重置管理员配置失败',
        details: (error as Error).message,
      },
      { status: 500 }
    );
  }
}
