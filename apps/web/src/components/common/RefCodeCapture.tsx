"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

/** Link mời dạng `/register?ref=84912345678` — ref là SĐT của người giới thiệu. */
export const REF_PHONE_KEY = "ujcha_ref_phone";

const clean = (v: string) => v.replace(/[^\d+]/g, "").slice(0, 20);

export function RefCodeCapture() {
  const searchParams = useSearchParams();

  useEffect(() => {
    const ref = clean(searchParams.get("ref") ?? "");
    if (ref.replace(/\D/g, "").length >= 8) setStoredRefPhone(ref);
  }, [searchParams]);

  return null;
}

export function getStoredRefPhone(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem(REF_PHONE_KEY);
  } catch {
    return null;
  }
}

export function setStoredRefPhone(v: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const c = v ? clean(v) : "";
    if (c) sessionStorage.setItem(REF_PHONE_KEY, c);
    else sessionStorage.removeItem(REF_PHONE_KEY);
  } catch {
    /* storage bị chặn */
  }
}

export function clearStoredRefPhone(): void {
  setStoredRefPhone(null);
}
