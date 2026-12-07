import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import '../lib/cron';

import './globals.css';
import 'sweetalert2/dist/sweetalert2.min.css';

import { getConfig } from '@/lib/config';

import ServiceWorkerRegister from '../components/ServiceWorkerRegister';
import { SiteProvider } from '../components/SiteProvider';
import { ThemeProvider } from '../components/ThemeProvider';

// Fonts are bundled (SIL OFL, see ./fonts) so builds never depend on
// fetching Google Fonts, which intermittently failed Cloudflare builds.
const display = localFont({
  src: [
    { path: './fonts/big-shoulders-display-latin-800-normal.woff2', weight: '800' },
    { path: './fonts/big-shoulders-display-latin-900-normal.woff2', weight: '900' },
  ],
  variable: '--font-display',
  display: 'swap',
});

const mono = localFont({
  src: [
    { path: './fonts/martian-mono-latin-400-normal.woff2', weight: '400' },
    { path: './fonts/martian-mono-latin-600-normal.woff2', weight: '600' },
  ],
  variable: '--font-mono',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const config = getConfig();

  return {
    title: config.SiteConfig.SiteName,
    description: '影視聚合',
    manifest: '/manifest.json',
    icons: {
      icon: '/favicon.ico',
      apple: '/icons/apple-touch-icon.png',
    },
    // iOS / iPadOS: open the Home Screen app full screen (no Safari UI).
    appleWebApp: {
      capable: true,
      title: config.SiteConfig.SiteName,
      statusBarStyle: 'black',
    },
    other: { 'mobile-web-app-capable': 'yes' },
  };
}

export const viewport: Viewport = {
  themeColor: '#0A0A0C',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const config = getConfig();

  return (
    <html lang='zh-TW' className='dark' suppressHydrationWarning>
      <body className={`${display.variable} ${mono.variable}`}>
        <SiteProvider
          siteName={config.SiteConfig.SiteName}
          announcement={config.SiteConfig.Announcement}
        >
          <ThemeProvider forcedTheme='dark' enableSystem={false}>
            {children}
          </ThemeProvider>
        </SiteProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
