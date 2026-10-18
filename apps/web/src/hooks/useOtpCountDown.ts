"use client";

import { useCallback, useEffect, useState } from "react";
import { RESEND_COOLDOWN_SECONDS } from "@/lib/auth-errors";

export function useOtpCountdown() {
  const [seconds, setSeconds] = useState(0);
  const start = useCallback(
    (s: number = RESEND_COOLDOWN_SECONDS) => setSeconds(Math.max(1, Math.ceil(s))),
    [],
  );
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return { seconds, label: `${mm}:${ss}`, start };
}