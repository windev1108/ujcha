"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { getSmsStatus } from "@/services/auth/api";

const FINAL = ["delivered", "failed"];

export function OtpDeliveryStatus({ smsLogId }: { smsLogId?: string }) {
  const t = useTranslations();
  const [elapsed, setElapsed] = useState(0);

  const { data } = useQuery({
    queryKey: ["sms-status", smsLogId],
    queryFn: () => getSmsStatus(smsLogId!),
    enabled: !!smsLogId,
    refetchInterval: (q) => (FINAL.includes(q.state.data?.status ?? "") ? false : 2000),
  });
  const status = data?.status ?? "queued";
  const done = FINAL.includes(status);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setElapsed(0);
    if (!smsLogId || done) return;
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [smsLogId, done]);

  if (!smsLogId) return null;

  const view =
    status === "delivered"
      ? { icon: <CheckCircle2 className="size-4 text-green-600" />, tone: "bg-green-50 text-green-700 ring-green-100", key: "otp_status_delivered" }
      : status === "failed"
        ? { icon: <XCircle className="size-4 text-red-500" />, tone: "bg-red-50 text-red-700 ring-red-100", key: "otp_status_failed" }
        : status === "sent"
          ? { icon: <Send className="size-4 text-[#1a3c34]" />, tone: "bg-[#1a3c34]/6 text-[#1a3c34] ring-[#1a3c34]/10", key: "otp_status_sent" }
          : { icon: <Loader2 className="size-4 animate-spin text-[#1a3c34]" />, tone: "bg-[#1a3c34]/6 text-[#1a3c34] ring-[#1a3c34]/10", key: "otp_status_queued" };

  return (
    <div role="status" aria-live="polite" className={`space-y-1 mt-4 rounded-xl px-3.5 py-2.5 text-xs ring-1 ${view.tone}`}>
      <p className="flex items-center gap-2 font-semibold">
        {view.icon}
        {t(view.key as never)}
        {!done && <span className="ml-auto tabular-nums opacity-60">{elapsed}s</span>}
      </p>
      {!done && <p className="leading-relaxed opacity-80">{t("otp_status_patience" as never)}</p>}
    </div>
  );
}