"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { io } from "socket.io-client";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRight, Check, Copy, Loader2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { env } from "@/config/env";
import { bankLabel } from "@/lib/banks";
import { extractErrorMessage } from "@/lib/utils";
import {
  claimGroupCollectionEntry,
  fetchGroupCollection,

  type GroupCollection,
  type GroupCollectionView,
} from "@/services/group-order/api";
import { BankQr } from "./BankQr";
import { PayCard } from "./CollectRoomShell";
import { useCopy } from "./useCopy";
import { isWalletCode, payoutLabel } from "@/lib/wallets";
import { WalletQr } from "./WalletQr";

/**
 * Trang QR mở từ link trong Google Sheet: điện thoại lưu ảnh về rồi quét bằng app ngân hàng.
 * Có `code` → QR riêng của một người (điền sẵn số tiền); không có → QR tài khoản chung.
 */
export function CollectQrShell({ token, code }: { token: string; code: string | null }) {
  const t = useTranslations();
  const [view, setView] = useState<GroupCollectionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchGroupCollection(token)
      .then((v) => !cancelled && setView(v))
      .catch(() => undefined)
      .finally(() => !cancelled && setLoading(false));
    const socket = io(`${env.API_URL}/group`, { transports: ["websocket", "polling"], reconnectionAttempts: 10 });
    socket.emit("join-room", { token });
    socket.on("collection-updated", (v: GroupCollectionView) => setView(v));
    socket.io.on("reconnect", () => socket.emit("join-room", { token }));
    return () => {
      cancelled = true;
      socket.disconnect();
    };
  }, [token]);

  const claim = useCallback(
    async (entryId: string) => {
      setBusy(true);
      try {
        setView(await claimGroupCollectionEntry(token, entryId));
      } catch (err) {
        toast.error(extractErrorMessage(err) ?? t("collect_error"));
      } finally {
        setBusy(false);
      }
    },
    [token, t],
  );

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="size-8 animate-spin text-[#1a3c34]" />
      </div>
    );
  }

  const collection = view?.collection ?? null;
  const entry = code ? collection?.entries.find((e) => e.code === code) ?? null : null;

  if (!collection || (code && !entry)) {
    return (
      <div className="container mx-auto max-w-[72rem] px-5 py-16 text-center">
        <p className="text-base font-semibold text-foreground">{t("collect_qr_not_found")}</p>
        <Link
          href={ROUTES.GROUP_ORDER_COLLECT(token)}
          className="mt-4 inline-flex h-11 items-center rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white hover:opacity-90"
        >
          {t("collect_qr_open_room")}
        </Link>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-md px-5 py-8 sm:py-12">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mb-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_qr_eyebrow")}</p>
        <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.3px] text-foreground">
          {entry ? t("collect_qr_title_member", { name: entry.name }) : t("collect_qr_title_shared")}
        </h1>
        {collection.orderPaymentCode && (
          <p className="mt-1 text-sm text-foreground/60">{t("collect_qr_order", { code: collection.orderPaymentCode })}</p>
        )}
      </motion.div>

      {entry ? (
        <PayCard
          entry={entry}
          collection={collection}
          isMine
          isHost={false}
          busy={busy}
          onClaim={() => void claim(entry.id)}
        />
      ) : (
        <SharedQrCard token={token} collection={collection} />
      )}

      <Link
        href={ROUTES.GROUP_ORDER_COLLECT(token)}
        className="mx-auto mt-5 flex w-fit items-center gap-1 text-sm font-semibold text-[#1a3c34] hover:underline"
      >
        {t("collect_qr_open_room")} <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}

function SharedQrCard({ token, collection }: { token: string; collection: GroupCollection }) {
  const t = useTranslations();
  const { copied, copy } = useCopy();
  const wallet = isWalletCode(collection.bankCode);

  const rows = [
    { key: "bank", label: wallet ? t("collect_pay_wallet") : t("collect_pay_bank"), value: payoutLabel(collection.bankCode), copyValue: null },
    { key: "acc", label: wallet ? t("collect_pay_phone") : t("collect_pay_account"), value: collection.accountNumber, copyValue: collection.accountNumber },
    { key: "holder", label: t("collect_pay_holder"), value: collection.accountName, copyValue: null },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4 rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6"
    >
      <p className="text-sm text-foreground/65">{t("collect_qr_shared_step")}</p>
      {isWalletCode(collection.bankCode) ? (
        <WalletQr wallet={collection.bankCode} payload={collection.qrPayload} fileName={`qr-thu-tien-${token}.png`} />
      ) : (
        <BankQr bankCode={collection.bankCode} accountNumber={collection.accountNumber} fileName={`qr-thu-tien-${token}.png`} />
      )}
      <div className="divide-y divide-black/6 rounded-2xl border border-black/6">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="w-20 shrink-0 text-foreground/50">{row.label}</span>
            <span className="min-w-0 flex-1 break-words font-semibold tabular-nums text-foreground">{row.value}</span>
            {row.copyValue && (
              <button
                type="button"
                onClick={() => void copy(row.key, row.copyValue!)}
                aria-label={t("collect_copy")}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-card px-2.5 text-xs font-semibold text-foreground/70 hover:bg-black/8"
              >
                {copied === row.key ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
              </button>
            )}
          </div>
        ))}
      </div>
    </motion.div>
  );
}
