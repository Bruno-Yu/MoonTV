/* eslint-disable no-console */
/**
 * The key that signs session cookies. It must NOT be derived from the owner's
 * PASSWORD: every friend can read their own cookie, and an HMAC keyed with a
 * human password can be brute-forced offline.
 *
 * 1. SESSION_SECRET env var, when set (at least 32 characters).
 * 2. D1 mode: a 256-bit random secret generated once by the server and kept
 *    in D1 (server_secrets). Created atomically — INSERT OR IGNORE, then read
 *    back — so concurrent isolates agree on one value. Nobody has to set or
 *    handle it. Deleting the row signs everyone out (a new one is generated).
 * 3. Other modes without SESSION_SECRET: a random secret per process
 *    (sessions end when the server restarts).
 *
 * The value is never logged and no API returns it.
 */

import { ensureD1 } from './d1.schema';

export const SESSION_SECRET_NAME = 'session_hmac_v1';
export const MIN_SECRET_LENGTH = 32;

let cached: string | null = null;
let warned = false;

function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getSessionSecret(): Promise<string> {
  const env = process.env.SESSION_SECRET;
  if (env) {
    if (env.length >= MIN_SECRET_LENGTH) return env;
    if (!warned) {
      warned = true;
      console.error(
        `SESSION_SECRET is shorter than ${MIN_SECRET_LENGTH} characters and is ignored`
      );
    }
  }
  if (cached) return cached;

  if (process.env.NEXT_PUBLIC_STORAGE_TYPE === 'cloudflare-d1') {
    const db = await ensureD1();
    // Fail closed: a per-isolate random key would sign users out at random.
    if (!db) throw new Error('D1 unavailable: cannot load the session secret');
    await db
      .prepare(
        'INSERT OR IGNORE INTO server_secrets (name, value, created_at) VALUES (?, ?, ?)'
      )
      .bind(SESSION_SECRET_NAME, randomHex(32), Date.now())
      .run();
    const row = await db
      .prepare('SELECT value FROM server_secrets WHERE name = ?')
      .bind(SESSION_SECRET_NAME)
      .first();
    if (!row || typeof row.value !== 'string' || row.value.length < 64) {
      throw new Error('session secret missing after insert');
    }
    cached = row.value as string;
    return cached;
  }

  if (!warned) {
    warned = true;
    console.warn(
      'SESSION_SECRET not set: using a random per-process session key'
    );
  }
  cached = randomHex(32);
  return cached;
}
