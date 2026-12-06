'use client';

/**
 * 畫面顯示用的簡轉繁（台灣用字）。
 *
 * 只改「畫面上看到的字」，不改資料本身：搜尋字串、收藏與觀看紀錄的
 * key、同名比對、播放網址參數都繼續用來源 API 回來的原始簡體字。
 *
 * OpenCC 詞庫約 430 KB（gzip），只在瀏覽器端第一次需要時以 dynamic
 * import 載入，伺服器端（Cloudflare Worker）不會打包它。載入完成前
 * 先顯示原文，完成後自動換成繁體。
 */

import { useEffect, useState } from 'react';

export type ZhConvert = (text: string) => string;

let converter: ZhConvert | null = null;
let pending: Promise<ZhConvert> | null = null;
const listeners = new Set<() => void>();
const memo = new Map<string, string>();
const MEMO_LIMIT = 5000;

export function loadZhConverter(): Promise<ZhConvert> {
  if (converter) return Promise.resolve(converter);
  if (!pending) {
    pending = import('opencc-js/cn2t')
      .then((mod) => {
        const raw = mod.Converter({ from: 'cn', to: 'tw' });
        converter = (text: string) => {
          const hit = memo.get(text);
          if (hit !== undefined) return hit;
          const out = raw(text);
          if (memo.size >= MEMO_LIMIT) memo.clear();
          memo.set(text, out);
          return out;
        };
        listeners.forEach((fn) => fn());
        return converter;
      })
      .catch(() => {
        // 載入失敗就維持原文，下次再試；顯示不該因此壞掉。
        pending = null;
        return (text: string) => text;
      });
  }
  return pending;
}

/** 已載入就轉換，否則回傳原文。 */
export function toDisplayZh(text: string): string {
  return converter ? converter(text) : text;
}

/** 回傳轉換函式；詞庫載入完成時會讓元件重新渲染一次。 */
export function useZhDisplay(): ZhConvert {
  const [, setReady] = useState(converter !== null);
  useEffect(() => {
    if (converter) return;
    const onReady = () => setReady(true);
    listeners.add(onReady);
    loadZhConverter();
    return () => {
      listeners.delete(onReady);
    };
  }, []);
  return toDisplayZh;
}

/** 在 JSX 文字節點使用：<Zh>{item.title}</Zh> */
export function Zh({ children }: { children?: string | number | null }) {
  const convert = useZhDisplay();
  if (children === null || children === undefined) return null;
  if (typeof children === 'number') return <>{children}</>;
  return <>{convert(children)}</>;
}
