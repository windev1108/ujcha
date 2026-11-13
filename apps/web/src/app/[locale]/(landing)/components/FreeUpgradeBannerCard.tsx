"use client";

import { ArrowRight, Check, ChevronsUp, Plus, Zap } from "lucide-react";
import { Button } from "@heroui/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import type { FreeUpgradePromo } from "@/services/free-upgrade/api";
import { CountdownBar, fmtDate } from "@/components/campaign/CampaignBannerCard";

const fmtVnd = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";

export function FreeUpgradeBannerCard({ promo: u }: { promo: FreeUpgradePromo }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();

  const benefits = [
    u.freeUpsize && { key: "upsize", icon: ChevronsUp, label: t("home_upgrade_benefit_upsize"), cap: u.maxUpsizeValue },
    u.freeTopping && { key: "topping", icon: Plus, label: t("home_upgrade_benefit_topping"), cap: u.maxToppingValue },
  ].filter(Boolean) as Array<{ key: string; icon: typeof Plus; label: string; cap: number }>;

  const conditions = [
    u.maxDrinkPrice > 0 && t("home_upgrade_cond_price", { amount: fmtVnd(u.maxDrinkPrice) }),
    t("home_upgrade_cond_cups", { count: u.maxCupsPerOrder }),
    u.channels.length > 0 &&
      t("home_upgrade_channels", {
        list: u.channels.map((c) => t(`home_upgrade_channel_${c}` as "home_upgrade_channel_delivery")).join(" · "),
      }),
  ].filter(Boolean) as string[];

  const desc =
    benefits.length === 2
      ? u.allowBoth ? "home_upgrade_desc_both" : "home_upgrade_desc_either"
      : u.freeUpsize ? "home_upgrade_desc_upsize" : "home_upgrade_desc_topping";

  return (
    <div className="relative overflow-hidden rounded-3xl bg-[#1a3c34] shadow-[0_24px_80px_-24px_rgba(26,60,52,0.6)]">
      <div className="pointer-events-none absolute -right-32 -top-32 size-[480px] rounded-full bg-[#2d6b5a]/40 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-20 left-12 size-72 rounded-full bg-amber-200/10 blur-3xl" aria-hidden />

      <div className="relative grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:gap-10 lg:p-10">
        {/* ── Trái: nội dung + quyền lợi ── */}
        <div className="flex flex-col gap-5">
          <div className="inline-flex w-fit items-center gap-2 rounded-full bg-[#99d6b3]/15 px-4 py-1.5 text-[11px] font-semibold text-[#99d6b3] ring-1 ring-[#99d6b3]/30">
            <Zap className="size-3 fill-[#99d6b3] text-[#99d6b3]" />
            {t("home_upgrade_eyebrow")}
          </div>

          <div>
            <h3 className="text-2xl font-bold leading-[1.15] tracking-tight text-white sm:text-[1.75rem] lg:text-[2rem]">{u.name}</h3>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-white/60">{t(desc)}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {benefits.map((b, i) => (
              <div key={b.key} className="flex min-w-[200px] flex-1 items-center gap-3">
                {i > 0 && (
                  <span className="-ml-1 text-xs font-semibold text-white/40">
                    {u.allowBoth ? "+" : t("quickadd_promo_or")}
                  </span>
                )}
                <div className="flex flex-1 items-center gap-3 rounded-2xl border border-[#99d6b3]/30 bg-[#99d6b3]/10 px-4 py-3 ring-1 ring-[#99d6b3]/20">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#99d6b3] text-[#1a3c34]">
                    <b.icon className="size-4" />
                  </span>
                  <div className="leading-tight">
                    <p className="text-sm font-bold text-white">{b.label}</p>
                    <p className="text-[11px] text-[#99d6b3]/70">
                      {b.cap > 0 ? t("home_upgrade_benefit_cap", { amount: fmtVnd(b.cap) }) : t("home_upgrade_free")}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Phải: điều kiện + CTA + countdown ── */}
        <div className="flex flex-col gap-5 border-t border-white/10 pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
          <ul className="flex flex-col gap-2 text-[13px] text-white/65">
            {conditions.map((c) => (
              <li key={c} className="inline-flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-[#99d6b3]" />
                {c}
              </li>
            ))}
          </ul>

          <Button
            onClick={() => router.push(ROUTES.MENU)}
            className="h-11 w-full rounded-full bg-white px-6 font-semibold text-[#1a3c34] shadow-lg transition-opacity hover:opacity-90 sm:w-fit"
          >
            {t("home_upgrade_cta")}
            <ArrowRight className="ml-1.5 size-4" />
          </Button>

          {u.endsAt && (
            <CountdownBar endAt={u.endsAt} note={`${t("expiry_label")} ${fmtDate(u.endsAt, locale)}`} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Nhúng trong PerksHub: không tự bọc section/container, nhận promos từ cha để khỏi query lặp. */
export function FreeUpgradeSection({ promos }: { promos: FreeUpgradePromo[] }) {
  if (promos.length === 0) return null;
  return (
    <>
      {promos.map((u) => (
        <FreeUpgradeBannerCard key={u.id} promo={u} />
      ))}
    </>
  );
}