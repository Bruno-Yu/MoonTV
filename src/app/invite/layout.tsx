import type { Metadata } from 'next';

// Invite links carry a one-time token in the address: the page must never
// send it on as a Referer (the site-wide header allows same-origin referers).
export const metadata: Metadata = { referrer: 'no-referrer' };

export default function InviteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
