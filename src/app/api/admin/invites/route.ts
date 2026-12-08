/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAccountStore, INVITE_TTL_MS } from '@/lib/account.store';
import { authorizeGlobal, Decision } from '@/lib/account-policy';

export const runtime = 'edge';

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_DAYS = 30;

function fail(d: Decision) {
  const { error, status } = d as { error: string; status: number };
  return NextResponse.json({ error }, { status });
}

async function guard(
  request: NextRequest,
  action: 'listInvites' | 'createInvite' | 'revokeInvite'
) {
  const store = getAccountStore();
  if (!store) {
    return {
      res: NextResponse.json(
        { error: '邀请功能需要 Cloudflare D1 存储' },
        { status: 400 }
      ),
    };
  }
  const caller = await resolveCaller(request, { fresh: true });
  if (!caller) {
    return {
      res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }
  const d = authorizeGlobal(caller.role, action);
  if (!d.ok) return { res: fail(d) };
  return { store, caller };
}

/** GET：邀请列表（不含 token，只有其哈希） */
export async function GET(request: NextRequest) {
  try {
    const g = await guard(request, 'listInvites');
    if (g.res) return g.res;
    return NextResponse.json(
      { invites: await g.store!.listInvites() },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error('invites GET failed:', err);
    return NextResponse.json({ error: '读取邀请失败' }, { status: 500 });
  }
}

/**
 * POST { action: 'create', note?, days? } → { url, expiresAt }（token 只显示这一次）
 * POST { action: 'revoke', id }
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: string;
      note?: unknown;
      days?: unknown;
      id?: unknown;
    };
    if (body.action === 'create') {
      const g = await guard(request, 'createInvite');
      if (g.res) return g.res;
      let ttl = INVITE_TTL_MS;
      if (body.days !== undefined) {
        const days = Number(body.days);
        if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
          return NextResponse.json(
            { error: `有效天数需为 1–${MAX_DAYS}` },
            { status: 400 }
          );
        }
        ttl = days * 24 * 3600_000;
      }
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const { token, id, expiresAt } = await g.store!.createInvite(
        g.caller!.username,
        note,
        ttl
      );
      const url = `${new URL(request.url).origin}/invite/${token}`;
      return NextResponse.json(
        { ok: true, id, url, expiresAt },
        { headers: NO_STORE }
      );
    }
    if (body.action === 'revoke') {
      const g = await guard(request, 'revokeInvite');
      if (g.res) return g.res;
      if (typeof body.id !== 'string' || !body.id) {
        return NextResponse.json({ error: '缺少邀请 id' }, { status: 400 });
      }
      if (!(await g.store!.revokeInvite(body.id))) {
        return NextResponse.json(
          { error: '邀请不存在或已使用、已撤销' },
          { status: 404 }
        );
      }
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: '参数格式错误' }, { status: 400 });
  } catch (err) {
    console.error('invites POST failed:', err);
    return NextResponse.json({ error: '邀请操作失败' }, { status: 500 });
  }
}
