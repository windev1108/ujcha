"use client";

import { useTranslations } from "next-intl";
import type { GroupOrderState } from "@/services/group-order/api";

function fmtVnd(n: number) {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";
}

/** Chỉ chủ nhóm (chế độ chủ trả) thấy — quyết định thành viên trả lại mình bao nhiêu. */
export function DiscountSharingCard({
  state,
  busy,
  onToggle,
}: {
  state: GroupOrderState;
  busy: boolean;
  onToggle: (enabled: boolean) => void;
}) {
  const t = useTranslations();
  const on = state.shareDiscount;
  const amount = fmtVnd(state.pricing.groupDiscount);
  return (
    <div className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)]">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("group_share_discount_eyebrow")}</p>
          <p className="mt-1 text-base font-semibold text-foreground">{t("group_share_discount_title")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={t("group_share_discount_title")}
          disabled={busy}
          onClick={() => onToggle(!on)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${on ? "bg-[#1a3c34]" : "bg-black/15"}`}
        >
          <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
        </button>
      </div>
      <p className="mt-2 text-sm text-foreground/65">
        {on ? t("group_share_discount_on", { amount }) : t("group_share_discount_off", { amount })}
      </p>
      <p className="mt-2 text-xs text-foreground/45">{t("group_share_discount_hint")}</p>
    </div>
  );
}
