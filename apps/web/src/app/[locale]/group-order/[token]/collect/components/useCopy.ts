"use client";

import { useCallback, useState } from "react";

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((k) => (k === key ? null : k)), 1800);
    } catch {
      // clipboard bị chặn — người dùng vẫn đọc được giá trị trên màn hình
    }
  }, []);
  return { copied, copy };
}
