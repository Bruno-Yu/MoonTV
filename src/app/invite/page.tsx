'use client';

import { useEffect, useState } from 'react';

import InviteClient from './InviteClient';

/**
 * Invite links look like /invite/<token>. The middleware rewrites them to
 * this static page (a dynamic segment would need Edge SSR of the whole
 * layout); the token is read from the address bar. /invite?token=<token>
 * works too.
 */
export default function InvitePage() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const fromPath = window.location.pathname.match(/^\/invite\/([^/?#]+)/);
    setToken(
      fromPath
        ? decodeURIComponent(fromPath[1])
        : new URLSearchParams(window.location.search).get('token') ?? ''
    );
  }, []);
  if (token === null) return null;
  return <InviteClient token={token} />;
}
