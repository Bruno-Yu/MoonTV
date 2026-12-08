import { NextRequest } from 'next/server';

/** Client IP: CF-Connecting-IP on Cloudflare, proxy headers elsewhere. */
export function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}
