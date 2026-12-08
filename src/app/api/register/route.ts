/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import { ensureConfigLoaded, getConfig } from '@/lib/config';
import { looksLikeOwner } from '@/lib/account-policy';
import { db } from '@/lib/db';
import {
  cookieMaxAge,
  createSessionCookie,
  sessionCookieOptions,
} from '@/lib/session';

export const runtime = 'edge';

// 读取存储类型环境变量，默认 localstorage
const STORAGE_TYPE =
  (process.env.NEXT_PUBLIC_STORAGE_TYPE as string | undefined) ||
  'localstorage';

export async function POST(req: NextRequest) {
  try {
    // localstorage 模式下不支持注册
    if (STORAGE_TYPE === 'localstorage') {
      return NextResponse.json(
        { error: '当前模式不支持注册' },
        { status: 400 }
      );
    }
    // D1 模式：只能用邀请连结建立账号（/api/invite），公开注册永远关闭
    if (STORAGE_TYPE === 'cloudflare-d1') {
      return NextResponse.json(
        { error: '请使用邀请连结建立账号' },
        { status: 403 }
      );
    }
    await ensureConfigLoaded({ fresh: true });

    const config = getConfig();
    // 校验是否开放注册
    if (!config.UserConfig.AllowRegister) {
      return NextResponse.json({ error: '当前未开放注册' }, { status: 400 });
    }

    const { username, password } = await req.json();

    if (!username || typeof username !== 'string') {
      return NextResponse.json({ error: '用户名不能为空' }, { status: 400 });
    }
    if (!password || typeof password !== 'string') {
      return NextResponse.json({ error: '密码不能为空' }, { status: 400 });
    }

    // 检查是否和管理员重复（不分大小写、全半形）
    if (looksLikeOwner(username)) {
      return NextResponse.json({ error: '用户已存在' }, { status: 400 });
    }

    try {
      // 检查用户是否已存在
      const exist = await db.checkUserExist(username);
      if (exist) {
        return NextResponse.json({ error: '用户已存在' }, { status: 400 });
      }

      await db.registerUser(username, password);

      // 添加到配置中并保存
      config.UserConfig.Users.push({
        username,
        role: 'user',
      });
      await db.saveAdminConfig(config);

      // 注册成功，设置与 /api/login 相同的 session cookie（新用户版本为 0）
      const response = NextResponse.json({ ok: true });
      const cookieValue = await createSessionCookie(username, 0);
      response.cookies.set(
        'auth',
        cookieValue,
        sessionCookieOptions(cookieMaxAge(cookieValue))
      );
      return response;
    } catch (err) {
      console.error('数据库注册失败', err);
      return NextResponse.json({ error: '数据库错误' }, { status: 500 });
    }
  } catch (error) {
    console.error('注册接口异常', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
