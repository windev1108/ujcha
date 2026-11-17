"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { findWallet, type WalletCode } from "@/lib/wallets";

/** QR ví điện tử (MoMo/ZaloPay) dựng từ payload VietQR do backend trả về — không cần proxy ảnh. */
export function WalletQr({
  wallet,
  payload,
  fileName,
}: {
  wallet: WalletCode;
  payload: string | null;
  fileName: string;
}) {
  const t = useTranslations();
  const [src, setSrc] = useState<string | null>(null);
  const w = findWallet(wallet);

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    void QRCode.toDataURL(payload, { width: 520, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setSrc(null));
    return () => {
      cancelled = true;
    };
  }, [payload]);

  const shown = payload ? src : null;

  const save = () => {
    if (!shown) return;
    const a = document.createElement("a");
    a.href = shown;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <>
      <div className="mx-auto w-full max-w-65 overflow-hidden rounded-2xl border border-black/6 bg-white">
        {w && (
          <div className="flex items-center justify-center gap-2 border-b border-black/6 py-2.5 text-sm font-semibold text-foreground">
            <Image src={w.logo} alt="" width={20} height={20} className="size-5 object-contain" />
            {w.label}
          </div>
        )}
        <div className="relative aspect-square w-full">
          {!shown && <div className="absolute inset-0 animate-pulse bg-surface-card" />}
          {shown && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt={t("collect_pay_qr_alt")} className="size-full object-contain" />
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={save}
        disabled={!shown}
        className="mx-auto flex h-11 w-fit items-center gap-1.5 rounded-full border border-black/16 bg-white px-5 text-sm font-semibold text-foreground hover:bg-black/4 disabled:opacity-60"
      >
        <Download className="size-4" /> {t("collect_pay_save_qr")}
      </button>
    </>
  );
}