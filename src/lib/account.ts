/**
 * Who is calling, and with which role — for API routes.
 *
 * In D1 mode the role comes from the users table (fresh, see
 * account.store), not from the per-isolate admin_config cache, so a demotion
 * or ban made in one isolate is seen by every other one. Redis mode keeps the
 * previous behaviour (role and ban flag from admin_config).
 */

import { NextRequest } from 'next/server';

import { Role } from './account.store';
import { getConfig } from './config';
import { authenticate } from './session';

export interface Caller {
  username: string;
  role: Role;
}

export async function resolveCaller(
  request: NextRequest
): Promise<Caller | null> {
  const user = await authenticate(request);
  if (!user) return null;
  if (user.role) return { username: user.username, role: user.role };

  const entry = getConfig().UserConfig.Users.find(
    (u) => u.username === user.username
  );
  if (entry?.banned) return null;
  return {
    username: user.username,
    role: entry?.role === 'admin' ? 'admin' : 'user',
  };
}
