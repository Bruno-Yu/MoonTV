/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { getAccountStore } from '@/lib/account.store';
import { authenticate } from '@/lib/session';

export const runtime = 'edge';

/**
 * Sign out on the server, not only in this browser: in D1 mode the session
 * version is bumped, so a copied cookie stops working too. This signs the
 * account out on every device.
 */
export async function POST(request: NextRequest) {
  const store = getAccountStore();
  if (store) {
    try {
      const user = await authenticate(request, Date.now(), { fresh: true });
      if (user) {
        if (user.role === 'owner') await store.bumpOwnerSessionVersion();
        else await store.bumpSessionVersion(user.username);
      }
    } catch (err) {
      console.error('logout: could not revoke the session', err);
    }
  }

  const response = NextResponse.json({ ok: true });
  // 清除认证cookie
  response.cookies.set('auth', '', {
    path: '/',
    expires: new Date(0),
    sameSite: 'strict',
    httpOnly: true,
    secure: true,
  });
  return response;
}
