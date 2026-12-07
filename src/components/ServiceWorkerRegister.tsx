'use client';

import { useEffect } from 'react';

/** The worker URL carries the build version, so each deploy installs anew. */
export function serviceWorkerUrl(version: string | undefined): string {
  return `/sw.js?v=${encodeURIComponent(version || 'dev')}`;
}

/**
 * Registers /sw.js in production builds only (a worker in `next dev` would
 * serve outdated chunks during development).
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const register = () => {
      navigator.serviceWorker
        .register(serviceWorkerUrl(process.env.NEXT_PUBLIC_APP_VERSION), {
          scope: '/',
          updateViaCache: 'none',
        })
        .catch(() => undefined);
    };
    // Do not compete with the first page load.
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
