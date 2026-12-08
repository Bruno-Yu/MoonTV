/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { resolveCaller } from '@/lib/account';
import { getAccountStore, Role } from '@/lib/account.store';
import {
  authorizeGlobal,
  authorizeTarget,
  Decision,
  looksLikeOwner,
  TargetAction,
  validateNewAccount,
} from '@/lib/account-policy';
import { ensureConfigLoaded, getConfig } from '@/lib/config';
import { getStorage } from '@/lib/db';
import { randomToken } from '@/lib/password';
import { IStorage } from '@/lib/types';

export const runtime = 'edge';

// 支持的操作类型
const ACTIONS = [
  'add',
  'ban',
  'unban',
  'setAdmin',
  'cancelAdmin',
  'setAllowRegister',
  'resetPassword',
  'delete',
  'forceSignOut',
] as const;
type Action = (typeof ACTIONS)[number];

// 旧动作名 → 权限矩阵中的动作
const TARGET_ACTION: Partial<Record<Action, TargetAction>> = {
  ban: 'disable',
  unban: 'enable',
  setAdmin: 'promote',
  cancelAdmin: 'demote',
  resetPassword: 'resetPassword',
  delete: 'delete',
  forceSignOut: 'forceSignOut',
};

// 仅 D1 模式支持（需要 users 表的状态栏位）
const D1_ONLY: Action[] = ['resetPassword', 'delete', 'forceSignOut'];

const NO_STORE = { 'Cache-Control': 'no-store' };

function fail(d: Decision) {
  const { error, status } = d as { error: string; status: number };
  return NextResponse.json({ error }, { status });
}

function localstorageRefused() {
  return NextResponse.json(
    { error: '不支持本地存储进行管理员配置' },
    { status: 400 }
  );
}

/** 一次性密码：16 个 URL 安全字符（96 bit） */
function generatePassword(): string {
  return randomToken(12);
}

/** GET：账号列表（站长与管理员） */
export async function GET(request: NextRequest) {
  await ensureConfigLoaded({ fresh: true });
  if (
    (process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage') === 'localstorage'
  ) {
    return localstorageRefused();
  }
  try {
    const caller = await resolveCaller(request, { fresh: true });
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const d = authorizeGlobal(caller.role, 'listUsers');
    if (!d.ok) return fail(d);

    const owner = process.env.USERNAME;
    const ownerRow = owner
      ? [
          {
            username: owner,
            role: 'owner',
            disabled: false,
            createdAt: null,
            lastLoginAt: null,
          },
        ]
      : [];
    const store = getAccountStore();
    const users = store
      ? (await store.listUsers()).filter((u) => u.username !== owner)
      : getConfig()
          .UserConfig.Users.filter((u) => u.username !== owner)
          .map((u) => ({
            username: u.username,
            role: u.role === 'admin' ? 'admin' : 'user',
            disabled: !!u.banned,
            createdAt: null,
            lastLoginAt: null,
          }));
    return NextResponse.json(
      {
        role: caller.role,
        me: caller.username,
        users: [...ownerRow, ...users],
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error('获取用户列表失败:', error);
    return NextResponse.json({ error: '获取用户列表失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  await ensureConfigLoaded({ fresh: true });
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') return localstorageRefused();

  try {
    const body = await request.json();

    const caller = await resolveCaller(request, { fresh: true });
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const {
      targetUsername, // 目标用户名
      targetPassword, // 目标用户密码（仅在添加用户时需要）
      allowRegister,
      action,
    } = body as {
      targetUsername?: string;
      targetPassword?: string;
      allowRegister?: boolean;
      action?: Action;
    };

    // 一般成员在查询任何目标之前就拒绝：回应与目标是否存在无关（防枚举）
    if (caller.role !== 'owner' && caller.role !== 'admin') {
      return NextResponse.json({ error: '权限不足' }, { status: 403 });
    }

    if (!action || !ACTIONS.includes(action)) {
      return NextResponse.json({ error: '参数格式错误' }, { status: 400 });
    }

    const adminConfig = getConfig();
    const storage: IStorage | null = getStorage();
    const store = getAccountStore();

    if (action === 'setAllowRegister') {
      // D1 模式以邀请连结取代开放注册，不能再打开
      if (store) {
        return NextResponse.json(
          { error: '已改用邀请连结，开放注册无法开启' },
          { status: 400 }
        );
      }
      const d = authorizeGlobal(caller.role, 'addUser');
      if (!d.ok) return fail(d);
      if (typeof allowRegister !== 'boolean') {
        return NextResponse.json({ error: '参数格式错误' }, { status: 400 });
      }
      adminConfig.UserConfig.AllowRegister = allowRegister;
      await storage.setAdminConfig(adminConfig);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    if (!targetUsername || typeof targetUsername !== 'string') {
      return NextResponse.json({ error: '缺少目标用户名' }, { status: 400 });
    }

    let targetEntry = adminConfig.UserConfig.Users.find(
      (u) => u.username === targetUsername
    );

    if (action === 'add') {
      const d = authorizeGlobal(caller.role, 'addUser');
      if (!d.ok) return fail(d);
      if (
        targetEntry ||
        looksLikeOwner(targetUsername) ||
        (store && (await store.getSessionState(targetUsername, true)))
      ) {
        return NextResponse.json({ error: '用户已存在' }, { status: 400 });
      }
      if (!targetPassword) {
        return NextResponse.json(
          { error: '缺少目标用户密码' },
          { status: 400 }
        );
      }
      if (typeof targetPassword !== 'string') {
        return NextResponse.json({ error: '参数格式错误' }, { status: 400 });
      }
      if (store) {
        // D1 模式套用与邀请注册相同的规则
        const invalid = validateNewAccount(targetUsername, targetPassword);
        if (invalid) {
          return NextResponse.json({ error: invalid }, { status: 400 });
        }
      }
      await storage.registerUser(targetUsername, targetPassword);
      // the existence check above cached "no such user"; drop it
      store?.forget(targetUsername);
      adminConfig.UserConfig.Users.push({
        username: targetUsername,
        role: 'user',
      });
      await storage.setAdminConfig(adminConfig);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    // ---- 针对既有账号的操作：权限矩阵 ----
    if (D1_ONLY.includes(action) && !store) {
      return NextResponse.json(
        { error: '此操作需要 Cloudflare D1 存储' },
        { status: 400 }
      );
    }

    let targetRole: Role | null = null;
    if (targetUsername === process.env.USERNAME) {
      targetRole = 'owner';
    } else if (store) {
      const state = await store.getSessionState(targetUsername, true);
      targetRole = state ? state.role : null;
    } else if (targetEntry) {
      targetRole = targetEntry.role;
    }

    // 站长与自己优先于“不存在”判断，与旧版行为一致
    if (targetRole === 'owner' || targetUsername === caller.username) {
      const d = authorizeTarget(
        caller,
        { username: targetUsername, role: targetRole ?? 'user' },
        TARGET_ACTION[action]!
      );
      if (!d.ok) return fail(d);
    }
    if (!targetRole) {
      return NextResponse.json({ error: '目标用户不存在' }, { status: 404 });
    }
    const d = authorizeTarget(
      caller,
      { username: targetUsername, role: targetRole },
      TARGET_ACTION[action]!
    );
    if (!d.ok) return fail(d);

    // admin_config 中的副本（旧画面与 redis 模式使用）
    if (!targetEntry) {
      targetEntry = {
        username: targetUsername,
        role: targetRole === 'admin' ? 'admin' : 'user',
      };
      adminConfig.UserConfig.Users.push(targetEntry);
    }

    let extra: Record<string, unknown> = {};
    switch (action) {
      case 'ban':
        targetEntry.banned = true;
        // D1：停用并让现有 session 立即失效
        if (store) await store.setDisabled(targetUsername, true);
        break;
      case 'unban':
        targetEntry.banned = false;
        if (store) await store.setDisabled(targetUsername, false);
        break;
      case 'setAdmin':
        if (targetRole === 'admin') {
          return NextResponse.json(
            { error: '该用户已是管理员' },
            { status: 400 }
          );
        }
        targetEntry.role = 'admin';
        if (store) await store.setRole(targetUsername, 'admin');
        break;
      case 'cancelAdmin':
        if (targetRole !== 'admin') {
          return NextResponse.json(
            { error: '目标用户不是管理员' },
            { status: 400 }
          );
        }
        targetEntry.role = 'user';
        // D1：降级后旧 cookie 立即失效，重新登录时拿到新角色
        if (store) await store.setRole(targetUsername, 'user');
        break;
      case 'resetPassword': {
        // 一次性显示的新密码；旧密码与所有 session 立即失效
        const password = generatePassword();
        await store!.setPassword(targetUsername, password);
        extra = { password };
        break;
      }
      case 'forceSignOut':
        await store!.bumpSessionVersion(targetUsername);
        break;
      case 'delete':
        // 删除账号及其播放记录、收藏、搜索历史（不可恢复）
        await store!.deleteUser(targetUsername);
        adminConfig.UserConfig.Users = adminConfig.UserConfig.Users.filter(
          (u) => u.username !== targetUsername
        );
        break;
    }

    await storage.setAdminConfig(adminConfig);
    return NextResponse.json({ ok: true, ...extra }, { headers: NO_STORE });
  } catch (error) {
    console.error('用户管理操作失败:', error);
    return NextResponse.json(
      {
        error: '用户管理操作失败',
        details: (error as Error).message,
      },
      { status: 500 }
    );
  }
}
