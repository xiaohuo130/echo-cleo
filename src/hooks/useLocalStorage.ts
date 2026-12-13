import { useEffect, useState } from 'react';

/**
 * 最小可用的本地持久化。
 * 读失败（首次打开 / 存档损坏）就用默认值；写失败（隐私模式、配额满）静默忽略，
 * 保证界面永远能用，不会因为存储异常白屏。
 */
export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 忽略写入失败
    }
  }, [key, value]);

  return [value, setValue] as const;
}
