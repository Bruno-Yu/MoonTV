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
