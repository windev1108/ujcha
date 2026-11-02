"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";
import { useTranslations } from "next-intl";
import { Download, Loader2 } from "lucide-react";
import { bankIconSrc, findBank } from "@/lib/banks";
import { buildVietQrPayload } from "@/lib/vietqr";

/** Logo chiếm ~22% cạnh mã (kể cả viền trắng) — mức H chịu được ~30% hỏng nên vẫn quét được. */
const LOGO_RATIO = 0.22;
const QUIET = 2;

/**
 * Mã VietQR có logo ngân hàng ở giữa, vẽ ngay trên trình duyệt. Có `amount` + `content` thì app
 * ngân hàng tự điền; không có thì người chuyển tự nhập.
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
  const bank = findBank(bankCode);

  const qr = useMemo(() => {
    if (!bank) return null;
    const payload = buildVietQrPayload({ bin: bank.bin, accountNumber, amount, content });
    const code = QRCode.create(payload, { errorCorrectionLevel: "H" });
    const n = code.modules.size;
    const dark = (r: number, c: number) => code.modules.get(r, c) === 1;
    // Chừa trống vùng logo để logo không đè lên nửa chấm.
    const hole = Math.ceil(n * LOGO_RATIO) | 1;
    const start = Math.floor((n - hole) / 2);
    const inHole = (r: number, c: number) => r >= start && r < start + hole && c >= start && c < start + hole;
    let path = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (dark(r, c) && !inHole(r, c)) path += `M${c + QUIET},${r + QUIET}h1v1h-1z`;
      }
    }
    return { n, path, dark, inHole, hole, start };
  }, [bank, accountNumber, amount, content]);

  if (!bank || !qr) return null;
  const size = qr.n + QUIET * 2;
  const logoBox = { x: qr.start + QUIET, y: qr.start + QUIET, s: qr.hole };
  const logoPad = qr.hole * 0.14;

  const save = async () => {
    setSaving(true);
    try {
      const px = 16;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size * px;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#000000";
      for (let r = 0; r < qr.n; r++) {
        for (let c = 0; c < qr.n; c++) {
          if (qr.dark(r, c) && !qr.inHole(r, c)) ctx.fillRect((c + QUIET) * px, (r + QUIET) * px, px, px);
        }
      }
      const img = new Image();
      img.src = bankIconSrc(bank);
      await img.decode();
      const inner = (logoBox.s - logoPad * 2) * px;
      ctx.drawImage(img, (logoBox.x + logoPad) * px, (logoBox.y + logoPad) * px, inner, inner);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-2xl border border-black/6 bg-white p-3">
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={t("collect_pay_qr_alt")} className="aspect-square w-full" shapeRendering="crispEdges">
          <rect width={size} height={size} fill="#ffffff" />
          <path d={qr.path} fill="#000000" />
          <image
            href={bankIconSrc(bank)}
            x={logoBox.x + logoPad}
            y={logoBox.y + logoPad}
            width={logoBox.s - logoPad * 2}
            height={logoBox.s - logoPad * 2}
            preserveAspectRatio="xMidYMid meet"
          />
        </svg>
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
