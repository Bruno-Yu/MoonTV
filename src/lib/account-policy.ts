/**
 * Who may do what to which account. Pure and checked on the server by every
 * account API; the UI only hides buttons the server would refuse anyway.
 *
 *                      target: user         target: admin       target: owner
 *  owner               everything           everything          nothing
 *  admin               all but role change  nothing             nothing
 *  user                nothing              nothing             nothing
 *
 * Plus: nobody acts on their own account through these actions (use the own
 * password change instead), only the owner changes roles and reads the full
 * login history, owner and admins create users and invites.
 */

import type { Role } from './account.store';

/** Usernames: 2–32 letters (any script), digits, _ . - */
export const USERNAME_RE = /^[\p{L}\p{N}_.-]{2,32}$/u;
export const MIN_PASSWORD_LENGTH = 8;
/** Bounds work and memory per request (PBKDF2 input, D1 keys). */
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_LOGIN_USERNAME_LENGTH = 64;

/** Comparison form of a name: NFKC + lower case (Bruno ≈ BRUNO ≈ Ｂｒｕｎｏ). */
export function nameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase();
}

/** True when `name` would look like the owner's name (case/width-insensitive). */
export function looksLikeOwner(name: string): boolean {
  const owner = process.env.USERNAME;
  return !!owner && nameKey(name) === nameKey(owner);
}

/** Shared server-side check for a new account's username and password. */
export function validateNewAccount(
  username: unknown,
  password: unknown
): string | null {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return '用户名需为 2–32 个字，只能包含文字、数字、_ . -';
  }
  if (
    typeof password !== 'string' ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return `密码需为 ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} 个字符`;
  }
  return null;
}

export type TargetAction =
  | 'resetPassword'
  | 'disable'
  | 'enable'
  | 'delete'
  | 'promote'
  | 'demote'
  | 'forceSignOut';

export type GlobalAction =
  | 'addUser'
  | 'createInvite'
  | 'listInvites'
  | 'revokeInvite'
  | 'listUsers'
  | 'viewAllLogins';

export const TARGET_ACTIONS: TargetAction[] = [
  'resetPassword',
  'disable',
  'enable',
  'delete',
  'promote',
  'demote',
  'forceSignOut',
];

export const GLOBAL_ACTIONS: GlobalAction[] = [
  'addUser',
  'createInvite',
  'listInvites',
  'revokeInvite',
  'listUsers',
  'viewAllLogins',
];

export type Decision =
  | { ok: true }
  | { ok: false; status: 400 | 403; error: string };

const ALLOW: Decision = { ok: true };
const deny = (status: 400 | 403, error: string): Decision => ({
  ok: false,
  status,
  error,
});

export function authorizeGlobal(actor: Role, action: GlobalAction): Decision {
  if (actor === 'owner') return ALLOW;
  if (actor === 'admin' && action !== 'viewAllLogins') return ALLOW;
  return deny(403, '权限不足');
}

export function authorizeTarget(
  actor: { username: string; role: Role },
  target: { username: string; role: Role },
  action: TargetAction
): Decision {
  if (actor.role === 'user') return deny(403, '权限不足');
  if (target.role === 'owner') return deny(403, '无法操作站长');
  if (actor.username === target.username) {
    return deny(400, '无法对自己进行此操作');
  }
  if ((action === 'promote' || action === 'demote') && actor.role !== 'owner') {
    return deny(403, '仅站长可设置或取消管理员');
  }
  if (target.role === 'admin' && actor.role !== 'owner') {
    return deny(403, '仅站长可操作管理员');
  }
  return ALLOW;
}
