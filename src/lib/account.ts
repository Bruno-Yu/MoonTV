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
import { ensureConfigLoaded, getConfig } from './config';
import { authenticate } from './session';

export interface Caller {
  username: string;
  role: Role;
}

/**
 * @param opts.fresh re-read the session version and role from D1 instead of
 *   the 5-second per-isolate cache. Admin and password routes pass it, so a
 *   demoted or disabled admin cannot act during that window.
 */
export async function resolveCaller(
  request: NextRequest,
  opts: { fresh?: boolean } = {}
): Promise<Caller | null> {
  const user = await authenticate(request, Date.now(), opts);
  if (!user) return null;
  if (user.role) return { username: user.username, role: user.role };

  await ensureConfigLoaded();
  const entry = getConfig().UserConfig.Users.find(
    (u) => u.username === user.username
  );
  if (entry?.banned) return null;
  return {
    username: user.username,
    role: entry?.role === 'admin' ? 'admin' : 'user',
  };
}

/** Signed-in username for user-data routes (signature, expiry, version). */
export async function requireUsername(
  request: NextRequest
): Promise<string | null> {
  const user = await authenticate(request);
  return user ? user.username : null;
}
