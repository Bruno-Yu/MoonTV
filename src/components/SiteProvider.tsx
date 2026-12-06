'use client';

import { createContext, ReactNode, useContext, useEffect } from 'react';

import { setApiToken } from '@/lib/api-token';

import MigratePrompt from '@/components/MigratePrompt';

const SiteContext = createContext<{ siteName: string; announcement?: string }>({
  // 默认值
  siteName: 'MoonTV',
  announcement:
    '本網站僅提供影視資訊搜尋服務，所有內容均來自第三方網站。本站不儲存任何影片資源，不對任何內容的準確性、合法性、完整性負責。',
});

export const useSite = () => useContext(SiteContext);

export function SiteProvider({
  children,
  siteName,
  announcement,
}: {
  children: ReactNode;
  siteName: string;
  announcement?: string;
}) {
  useEffect(() => {
    fetch('/api/server-config')
      .then((r) => r.json())
      .then((data) => {
        if (data?.apiToken) setApiToken(data.apiToken);
      })
      .catch(() => {
        // server-config fetch failure is non-fatal
      });
  }, []);

  return (
    <SiteContext.Provider value={{ siteName, announcement }}>
      {children}
      <MigratePrompt />
    </SiteContext.Provider>
  );
}
