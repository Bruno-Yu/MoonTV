/**
 * Where to go after login: only same-site paths. "/x" is fine; "//evil.com",
 * "/\evil.com" and absolute URLs (open redirect) fall back to "/".
 */
export function safeRedirect(target: string | null | undefined): string {
  if (!target || !target.startsWith('/') || /^\/[\\/]/.test(target)) return '/';
  return target;
}
