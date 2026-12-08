/**
 * Password hashing for stored user accounts (Edge Runtime / Workers safe:
 * Web Crypto only).
 *
 * Format: `pbkdf2-sha256$<iterations>$<salt b64url>$<hash b64url>`
 * Algorithm, iteration count and salt live with the hash, so the iteration
 * count can change later without breaking existing rows.
 *
 * Iterations: 100,000. Cloudflare Workers rejects PBKDF2 above 100,000
 * iterations ("iteration counts above 100000 are not supported"), so this is
 * the strongest setting the platform allows. It costs about 12 ms of CPU on
 * an M-series Mac (native BoringSSL in Workers is similar) and runs only on
 * login, password change and account creation, never on ordinary requests.
 * On the Workers Free plan (10 ms CPU per request) a login may run slightly
 * over; Cloudflare tolerates occasional bursts, and if error 1102 shows up
 * the constant can be lowered: stored hashes keep their own count and are
 * upgraded on the next login when the count rises again.
 *
 * Legacy format (before 2026-12): 64 hex chars = HMAC-SHA256(password,
 * key=password), no salt. Verified only to upgrade it on the next login.
 */

export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const PREFIX = 'pbkdf2-sha256';

export interface PasswordCheck {
  ok: boolean;
  /** true when the stored hash should be replaced with hashPassword(). */
  needsRehash: boolean;
}

const enc = new TextEncoder();

function toB64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Compare without an early exit, so timing does not reveal the prefix. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Constant-time string comparison (UTF-8 bytes). */
export function constantTimeEqualStr(a: string, b: string): boolean {
  return constantTimeEqual(enc.encode(a), enc.encode(b));
}

async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    HASH_BITS
  );
  return new Uint8Array(bits);
}

async function legacyHmac(password: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, enc.encode(password))
  );
}

/**
 * Spend the same PBKDF2 work as a real check. Used for unknown usernames and
 * the owner (whose password is compared with the env var), so login timing
 * does not reveal which usernames exist.
 */
export async function dummyPasswordWork(password: string): Promise<void> {
  await pbkdf2(password, new Uint8Array(SALT_BYTES), PBKDF2_ITERATIONS);
}

export async function hashPassword(
  password: string,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await pbkdf2(password, salt, iterations);
  return `${PREFIX}$${iterations}$${toB64url(salt)}$${toB64url(hash)}`;
}

export function isLegacyHash(stored: string): boolean {
  return /^[0-9a-f]{64}$/.test(stored);
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<PasswordCheck> {
  if (typeof stored !== 'string') return { ok: false, needsRehash: false };

  if (isLegacyHash(stored)) {
    // Same cost as a PBKDF2 check, so response time does not tell legacy
    // accounts apart.
    await dummyPasswordWork(password);
    const ok = constantTimeEqual(
      await legacyHmac(password),
      hexToBytes(stored)
    );
    return { ok, needsRehash: ok };
  }

  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    return { ok: false, needsRehash: false };
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1) {
    return { ok: false, needsRehash: false };
  }
  try {
    const salt = fromB64url(parts[2]);
    const expected = fromB64url(parts[3]);
    const actual = await pbkdf2(password, salt, iterations);
    const ok = constantTimeEqual(actual, expected);
    return { ok, needsRehash: ok && iterations < PBKDF2_ITERATIONS };
  } catch {
    return { ok: false, needsRehash: false };
  }
}

/** Random URL-safe token (default 32 bytes = 256 bits). */
export function randomToken(bytes = 32): string {
  return toB64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** SHA-256 hex of a token, for storing invite/reset tokens hashed. */
export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(
    await crypto.subtle.digest('SHA-256', enc.encode(s))
  );
  return Array.from(d)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
