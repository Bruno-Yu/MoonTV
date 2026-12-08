/**
 * Signed session cookies for the database storage modes (Edge safe).
 *
 * Cookie `auth` = URI-encoded JSON
 *   { v: 2, username, sv, iat, exp, signature }
 * signature = HMAC-SHA256(`v2|username|sv|iat|exp`, session secret)
 * The secret is never the owner's PASSWORD (see session-secret.ts).
 *
 * - sv: the user's session_version in D1 when the cookie was issued. Ban,
 *   delete, role change, password change and "force sign-out" increment it,
 *   so older cookies stop working on the next request.
 * - exp: idle lifetime SESSION_TTL_MS, renewed by the middleware once the
 *   cookie is older than RENEW_AFTER_MS (sliding), never past iat +
 *   ABSOLUTE_MAX_MS, after which the password must be entered again.
 *
 * Lifetimes: 3 days idle / 30 days absolute. The old cookie never expired
 * server-side (its timestamp was not checked). 3 days keeps a friend who
 * watches every few days signed in on the TV or phone, while a cookie left
 * on a device that is no longer used dies within 3 days; the 30-day cap
 * bounds a copied cookie even on an active device. Revocation no longer
 * depends on expiry (session version), so these limits only bound exposure.
 *
 * Owner (USERNAME/PASSWORD env) has no users row; in D1 mode their session
 * version is kept in schema_meta so logout can revoke their sessions too.
 */

import { NextRequest } from 'next/server';

import { getAccountStore, Role } from './account.store';
import { getAuthInfoFromCookie, verifySignature } from './auth';
import { getSessionSecret } from './session-secret';

export const SESSION_TTL_MS = 3 * 24 * 3600_000;
export const RENEW_AFTER_MS = 24 * 3600_000;
export const ABSOLUTE_MAX_MS = 30 * 24 * 3600_000;

export interface SessionPayload {
  username: string;
  sv: number;
  iat: number;
  exp: number;
}

export interface AuthenticatedUser {
  username: string;
  /** owner, or the D1 role; null in redis mode (routes resolve it). */
  role: Role | null;
  /** A renewed cookie value to set on the response, when due. */
  renewedCookie?: string;
}

function signingKey(): Promise<string> {
  return getSessionSecret();
}

function payloadString(p: SessionPayload): string {
  return `v2|${p.username}|${p.sv}|${p.iat}|${p.exp}`;
}

async function hmacHex(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createSessionCookie(
  username: string,
  sv: number,
  iat = Date.now(),
  now = Date.now()
): Promise<string> {
  const exp = Math.min(now + SESSION_TTL_MS, iat + ABSOLUTE_MAX_MS);
  const p: SessionPayload = { username, sv, iat, exp };
  const signature = await hmacHex(payloadString(p), await signingKey());
  return encodeURIComponent(JSON.stringify({ v: 2, ...p, signature }));
}

/** Cookie attributes; maxAge follows the session's exp. */
export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    path: '/',
    maxAge: Math.max(0, Math.floor(maxAgeSeconds)),
    sameSite: 'strict' as const,
    httpOnly: true,
    secure: true,
  };
}

export function clearedCookieOptions() {
  return { ...sessionCookieOptions(0), expires: new Date(0) };
}

/** Verify signature and expiry only (no D1). */
export async function readSession(
  request: NextRequest,
  now = Date.now()
): Promise<SessionPayload | null> {
  const raw = getAuthInfoFromCookie(request) as Record<string, unknown> | null;
  if (!raw || raw.v !== 2) return null;
  const { username, sv, iat, exp, signature } = raw;
  if (
    typeof username !== 'string' ||
    !username ||
    typeof signature !== 'string' ||
    !Number.isInteger(sv) ||
    !Number.isInteger(iat) ||
    !Number.isInteger(exp)
  ) {
    return null;
  }
  const p: SessionPayload = {
    username,
    sv: sv as number,
    iat: iat as number,
    exp: exp as number,
  };
  if (
    !(await verifySignature(payloadString(p), signature, await signingKey()))
  ) {
    return null;
  }
  if (p.exp <= now || now - p.iat > ABSOLUTE_MAX_MS) return null;
  return p;
}

/**
 * Full check for protected requests: signature, expiry, and (D1 mode) that
 * the account still exists, is enabled and the session version matches.
 */
export async function authenticate(
  request: NextRequest,
  now = Date.now(),
  opts: { fresh?: boolean } = {}
): Promise<AuthenticatedUser | null> {
  const p = await readSession(request, now);
  if (!p) return null;

  let role: Role | null = null;
  const store = getAccountStore();
  if (p.username === process.env.USERNAME) {
    if (store && (await store.getOwnerSessionVersion(opts.fresh)) !== p.sv) {
      return null;
    }
    role = 'owner';
  } else {
    if (store) {
      const state = await store.getSessionState(p.username, opts.fresh);
      if (!state || state.disabled || state.sessionVersion !== p.sv) {
        return null;
      }
      role = state.role;
    }
  }

  const result: AuthenticatedUser = { username: p.username, role };
  const issuedAt = p.exp - SESSION_TTL_MS;
  const renewedExp = Math.min(now + SESSION_TTL_MS, p.iat + ABSOLUTE_MAX_MS);
  // Renew once a day; near the absolute cap there is nothing to extend.
  if (now - issuedAt >= RENEW_AFTER_MS && renewedExp - p.exp > 60_000) {
    result.renewedCookie = await createSessionCookie(
      p.username,
      p.sv,
      p.iat,
      now
    );
  }
  return result;
}

/** maxAge (s) for a cookie value produced by createSessionCookie. */
export function cookieMaxAge(cookieValue: string, now = Date.now()): number {
  const { exp } = JSON.parse(decodeURIComponent(cookieValue));
  return (exp - now) / 1000;
}
