/**
 * Jest stand-in for @cloudflare/next-on-pages (its package cannot be loaded
 * outside a Workers build). Behaves like code running outside a Cloudflare
 * request; tests that need D1 mock getRequestContext() themselves.
 */
export function getRequestContext(): never {
  throw new Error('getRequestContext() called outside a Cloudflare request');
}
