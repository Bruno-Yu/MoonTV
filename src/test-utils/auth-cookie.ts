import { NextRequest } from 'next/server';

/** Same HMAC-SHA256 hex signature /api/login writes into the auth cookie. */
export async function hmacHex(data: string, secret: string): Promise<string> {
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

export function encodeAuthCookie(data: Record<string, unknown>): string {
  return encodeURIComponent(JSON.stringify(data));
}

/** Cookie value for a database-mode user, signed with PASSWORD. */
export async function userCookie(
  username: string,
  secret: string
): Promise<string> {
  return encodeAuthCookie({
    username,
    signature: await hmacHex(username, secret),
    timestamp: Date.now(),
  });
}

export function request(
  url: string,
  init: {
    method?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): NextRequest {
  const headers = new Headers(init.headers);
  if (init.cookie !== undefined) headers.set('cookie', `auth=${init.cookie}`);
  let body: string | undefined;
  if (init.body !== undefined) {
    body =
      typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    headers.set('content-type', 'application/json');
  }
  return new NextRequest(new URL(url, 'http://localhost'), {
    method: init.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
  });
}
