import type { Metadata, Viewport } from 'next';
import { Big_Shoulders_Display, Martian_Mono } from 'next/font/google';
import '../lib/cron';

import './globals.css';
import 'sweetalert2/dist/sweetalert2.min.css';

import { getConfig } from '@/lib/config';

import { SiteProvider } from '../components/SiteProvider';
import { ThemeProvider } from '../components/ThemeProvider';

const display = Big_Shoulders_Display({
  subsets: ['latin'],
  weight: ['800', '900'],
  variable: '--font-display',
  display: 'swap',
});

const mono = Martian_Mono({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const config = getConfig();

  return {
    title: config.SiteConfig.SiteName,
    description: '影视聚合',
    manifest: '/manifest.json',
    icons: {
      icon: '/favicon.ico',
      apple: '/icons/apple-touch-icon.png',
    },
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
      </body>
    </html>
  );
}
