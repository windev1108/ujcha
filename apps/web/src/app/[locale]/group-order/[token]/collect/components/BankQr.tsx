"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Loader2 } from "lucide-react";
import { findBank } from "@/lib/banks";

const SEPAY_QR_BASE = "https://qr.sepay.vn/img";

function buildSepayQrUrl(bank: string, acc: string, amount?: number, des?: string): string {
  const params = new URLSearchParams({ bank, acc, template: "" });
  if (amount && amount > 0) params.set("amount", String(Math.round(amount)));
  if (des) params.set("des", des);
  return `${SEPAY_QR_BASE}?${params.toString()}`;
}

/**
 * Mã VietQR do SePay dựng (khung VietQR/NAPAS). Có `amount` + `content` thì app ngân hàng tự điền;
 * không có thì người chuyển tự nhập.
 */
export function BankQr({
  bankCode,
  accountNumber,
  amount,
  content,
  fileName,
}: {
  bankCode: string;
  accountNumber: string;
  amount?: number;
  content?: string;
  fileName: string;
}) {
  const t = useTranslations();
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const bank = findBank(bankCode);

  if (!bank) return null;
  const qrUrl = buildSepayQrUrl(bank.value, accountNumber, amount, content);

  const save = async () => {
    setSaving(true);
    try {
      // qr.sepay.vn không trả CORS nên phải đi qua proxy cùng origin mới tải về được.
      const res = await fetch(`/api/qr-proxy?url=${encodeURIComponent(qrUrl)}`);
      if (!res.ok) throw new Error("qr fetch failed");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      window.open(qrUrl, "_blank", "noopener");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="relative mx-auto aspect-4/5 w-full max-w-65 overflow-hidden rounded-2xl border border-black/6 bg-white">
        {!loaded && <div className="absolute inset-0 animate-pulse bg-surface-card" />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={qrUrl}
          src={qrUrl}
          alt={t("collect_pay_qr_alt")}
          onLoad={() => setLoaded(true)}
          className="size-full object-contain"
        />
      </div>
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="mx-auto flex h-11 w-fit items-center gap-1.5 rounded-full border border-black/16 bg-white px-5 text-sm font-semibold text-foreground hover:bg-black/4 disabled:opacity-60"
      >
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} {t("collect_pay_save_qr")}
      </button>
    </>
  );
}
