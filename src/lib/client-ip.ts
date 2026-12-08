import { NextRequest } from 'next/server';

/** Used when CF-Connecting-IP is missing (local dev, direct calls). */
export const UNKNOWN_IP = 'local';

/**
 * Client IP from CF-Connecting-IP only. Cloudflare sets it and overwrites any
 * value the client sends. X-Forwarded-For / X-Real-IP are client-controlled
 * and would let a caller pick a fresh IP for every guess, so they are never
 * used. Without the header everything shares one fixed placeholder.
 */
export function getClientIp(request: NextRequest): string {
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  return ip ? ip.slice(0, 64) : UNKNOWN_IP;
}
