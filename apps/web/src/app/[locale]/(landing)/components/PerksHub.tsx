"use client";

import { motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, ChevronsUp, Coins, Gift, Plus, QrCode, Sparkles, UserPlus, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { fetchGroupOrderConfig, type GroupDiscountTier } from "@/services/group-order/api";
import { usePromotionsQuery } from "@/services/promotions/hooks";
import { useReferralPublicConfigQuery } from "@/services/referral/hooks";
import { useAuthStore } from "@/store/auth-store";
import { RevealSection, revealTransition } from "./RevealSection";
import { useFreeUpgradesQuery } from "@/services/free-upgrade/hooks";
import { FreeUpgradePromo } from "@/services/free-upgrade/api";
import { ReactNode } from "react";

const fmtVnd = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";

function tierValue(tier: Pick<GroupDiscountTier, "discountType" | "discountValue">) {
  return tier.discountType === "percent" ? `-${tier.discountValue}%` : `-${fmtVnd(tier.discountValue)}`;
}

const cardMotion = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-48px" },
  transition: { ...revealTransition, delay: i * 0.07 },
});

function CampaignCard({ promo: u, index, wide }: { promo: FreeUpgradePromo; index: number; wide: boolean }) {
  const t = useTranslations();
  const benefits = [
    u.freeUpsize && { key: "upsize", icon: <ChevronsUp className="size-4" />, label: t("home_upgrade_benefit_upsize"), cap: u.maxUpsizeValue },
    u.freeTopping && { key: "topping", icon: <Plus className="size-4" />, label: t("home_upgrade_benefit_topping"), cap: u.maxToppingValue },
  ].filter(Boolean) as Array<{ key: string; icon: ReactNode; label: string; cap: number }>;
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
    <motion.div {...cardMotion(index)}>
      <Link
        href={ROUTES.MENU}
        className={`group relative flex h-full gap-5 overflow-hidden rounded-3xl border border-amber-200/70 bg-gradient-to-br from-[#fff9ec] via-white to-[#f0faf6] p-6 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] transition-shadow hover:shadow-xl sm:p-7 ${wide ? "flex-col sm:flex-row sm:items-center" : "flex-col"
          }`}
      >
        <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-amber-200/30 blur-3xl" />
        <div className="relative min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-[#1a3c34] text-white">
              <Gift className="size-5" />
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("home_upgrade_eyebrow")}</span>
            {u.endsAt && (
              <span className="ml-auto rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                {t("home_upgrade_until", { date: new Date(u.endsAt).toLocaleDateString("vi-VN") })}
              </span>
            )}
          </div>
          <h3 className="mt-4 text-xl font-semibold tracking-[-0.3px] text-foreground sm:text-2xl">{u.name}</h3>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-foreground/60">{t(desc)}</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {benefits.map((b) => (
              <li key={b.key} className="inline-flex items-center gap-1.5 rounded-full bg-[#1a3c34] px-3.5 py-1.5 text-[13px] font-semibold text-white">
                {b.icon}
                {b.label}
                {b.cap > 0 && (
                  <span className="font-medium text-white/65">· {t("home_upgrade_benefit_cap", { amount: fmtVnd(b.cap) })}</span>
                )}
              </li>
            ))}
          </ul>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-foreground/60">
            {conditions.map((c) => (
              <li key={c} className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 shrink-0 text-[#5a8f7a]" />
                {c}
              </li>
            ))}
          </ul>
        </div>
        <span
          className={`relative inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white transition-opacity group-hover:opacity-90 ${wide ? "self-start sm:self-center" : "mt-auto self-start"
            }`}
        >
          {t("home_upgrade_cta")} <ArrowRight className="size-4" />
        </span>
      </Link>
    </motion.div>
  );
}

/**
 * Các chương trình ưu đãi đang chạy — số liệu lấy từ cấu hình công khai; chương trình nào
 * tắt thì thẻ đó tự ẩn, không còn gì thì ẩn cả khối.
 */
export function PerksHub() {
  const t = useTranslations();
  const { data: group } = useQuery({
    queryKey: ["group-order", "public-config"],
    queryFn: fetchGroupOrderConfig,
    staleTime: 5 * 60 * 1000,
  });
  const { data: promotions } = usePromotionsQuery();
  const { data: referral } = useReferralPublicConfigQuery();
  const { data: upgrades = [] } = useFreeUpgradesQuery();
  const upgradeOn = upgrades.length > 0;

  const groupOn = !!group?.isEnabled;
  const tiers = [...(group?.discountTiers ?? [])].sort(
    (a, b) => a.minParticipants - b.minParticipants || a.minSubtotal - b.minSubtotal,
  );
  const percentTiers = tiers.filter((x) => x.discountType === "percent");
  const maxPercent = percentTiers.length ? Math.max(...percentTiers.map((x) => x.discountValue)) : null;
  const reward = group?.hostReward?.isEnabled ? group.hostReward : null;
  const campaign = promotions?.campaign ?? null;
  const basePercent = promotions?.pointConfig ? Number(promotions.pointConfig.earnPercent) : 0;
  // Campaign đang chạy thay hẳn tỉ lệ gốc khi tích điểm (PointPolicyService.resolve), nên hiển thị đúng số của campaign.
  const earnPercent = campaign ? Number(campaign.earnPercent) : basePercent;
  const referralOn = !!referral?.isActive;
  const isLoggedIn = !!useAuthStore((s) => s.accessToken);
  // Điểm chào mừng cộng cho mọi tài khoản mới khi chương trình giới thiệu đang bật (PointService.grantSignupBonus).
  const signupPoints = referralOn ? (referral?.signupBonusPoints ?? 0) : 0;
  const pointRate = promotions?.pointConfig?.pointRate ?? 0;
  const showSignup = !isLoggedIn && signupPoints > 0;

  if (!groupOn && earnPercent <= 0 && !referralOn && !showSignup && !upgradeOn) return null;
  const sideCards = (earnPercent > 0 ? 1 : 0) + (referralOn ? 1 : 0);
  const hasBento = groupOn || sideCards > 0;
  return (
    <RevealSection className="px-4 py-12 sm:px-6 sm:py-16">
      <div className="container mx-auto flex flex-col gap-4 sm:gap-5">
        <div className="mb-3">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("home_perks_eyebrow")}</p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{t("home_perks_title")}</h2>
        </div>


        {hasBento && (
          <div className={`grid gap-4 sm:gap-5 ${groupOn && sideCards > 0 ? "lg:grid-cols-3" : sideCards === 2 ? "md:grid-cols-2" : ""}`}>
            {groupOn && (
              <motion.div {...cardMotion(0)} className={groupOn && sideCards > 0 ? "lg:col-span-2 lg:row-span-2" : ""}>
                <Link
                  href={ROUTES.GROUP_ORDERS}
                  className="group relative flex h-full flex-col overflow-hidden rounded-3xl bg-gradient-to-br from-[#1a3c34] via-[#1e4438] to-[#112a21] p-6 text-white transition-shadow hover:shadow-xl sm:p-8"
                >
                  <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-[#99d6b3]/[0.08] blur-3xl" />
                  <div className="relative flex items-center gap-2">
                    <span className="flex size-10 items-center justify-center rounded-2xl bg-white/10">
                      <Users className="size-5 text-[#99d6b3]" />
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">{t("home_group_eyebrow")}</span>
                  </div>
                  <h3 className="relative mt-5 max-w-md text-2xl font-semibold tracking-[-0.3px] sm:text-[28px]">
                    {maxPercent !== null ? t("home_group_title_discount", { value: maxPercent }) : t("home_group_title")}
                  </h3>
                  <p className="relative mt-3 max-w-md text-sm leading-relaxed text-white/65">
                    {reward
                      ? t("home_group_desc_reward", { count: reward.minParticipants })
                      : t("home_group_desc")}
                  </p>

                  {tiers.length > 0 && (
                    <ul className="relative mt-6 flex flex-wrap gap-2">
                      {tiers.map((tier) => (
                        <li key={tier.id} className="rounded-full bg-white/10 px-3.5 py-1.5 text-[13px] font-semibold ring-1 ring-white/15">
                          {t("home_group_tier", { count: tier.minParticipants })}{" "}
                          <span className="text-[#99d6b3]">{tierValue(tier)}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <ul className="relative mt-6 grid gap-2.5 text-sm text-white/80 sm:grid-cols-2">
                    {[
                      { icon: <Sparkles className="size-4" />, label: t("home_group_point_auto") },
                      ...(reward ? [{ icon: <Gift className="size-4" />, label: t("home_group_point_reward") }] : []),
                      { icon: <QrCode className="size-4" />, label: t("home_group_point_collect") },
                      { icon: <Check className="size-4" />, label: t("home_group_point_guest") },
                    ].map((p) => (
                      <li key={p.label} className="flex items-center gap-2">
                        <span className="text-[#99d6b3]">{p.icon}</span>
                        {p.label}
                      </li>
                    ))}
                  </ul>

                  <div className="relative mt-auto pt-8">
                    <span className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-[#1a3c34] transition-opacity group-hover:opacity-90">
                      {t("home_group_cta")}
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              </motion.div>
            )}
            {sideCards > 0 && (
              <div
                className={`grid auto-rows-fr gap-4 sm:gap-5 ${sideCards === 2 ? (groupOn ? "md:grid-cols-2 lg:grid-cols-1" : "md:grid-cols-2") : ""
                  }`}
              >
                {earnPercent > 0 && (
                  <motion.div {...cardMotion(1)}>
                    <Link
                      href={ROUTES.PROMOTIONS}
                      className="group flex h-full flex-col rounded-3xl border border-black/6 bg-white p-6 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] transition-shadow hover:shadow-xl"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex size-10 items-center justify-center rounded-2xl bg-[#1a3c34]/8">
                          <Coins className="size-5 text-[#1a3c34]" />
                        </span>
                        {campaign && (
                          <span className="max-w-[60%] truncate rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                            {campaign.name}
                          </span>
                        )}
                      </div>
                      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("home_points_eyebrow")}</p>
                      <h3 className="mt-1 flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-foreground">
                        {t("home_points_title", { value: earnPercent })}
                        {campaign && basePercent > 0 && basePercent !== earnPercent && (
                          <span className="text-sm font-medium tabular-nums text-muted line-through">{basePercent}%</span>
                        )}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-foreground/60">{t("home_points_desc")}</p>
                      <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-[#1a3c34] group-hover:underline">
                        {t("home_points_cta")} <ArrowRight className="size-4" />
                      </span>
                    </Link>
                  </motion.div>
                )}

                {referralOn && referral && (
                  <motion.div {...cardMotion(2)}>
                    <Link
                      href={ROUTES.REFERRAL}
                      className="group flex h-full flex-col rounded-3xl border border-black/6 bg-white p-6 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] transition-shadow hover:shadow-xl"
                    >
                      <span className="flex size-10 items-center justify-center rounded-2xl bg-[#1a3c34]/8">
                        <UserPlus className="size-5 text-[#1a3c34]" />
                      </span>
                      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("home_referral_eyebrow")}</p>
                      <h3 className="mt-1 text-lg font-semibold text-foreground">{t("home_referral_title")}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-foreground/60">
                        {referral.signupBonusPoints > 0
                          ? t("home_referral_desc", { percent: referral.referrerCommissionPercent, points: referral.signupBonusPoints })
                          : t("home_referral_desc_no_bonus", { percent: referral.referrerCommissionPercent })}
                      </p>
                      <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-[#1a3c34] group-hover:underline">
                        {t("home_referral_cta")} <ArrowRight className="size-4" />
                      </span>
                    </Link>
                  </motion.div>
                )}
              </div>
            )}
          </div>
        )}
        {upgradeOn && (
          <div className="mt-4 grid gap-4 sm:mt-5 sm:gap-5 md:grid-cols-2">
            {upgrades.map((u, i) => (
              <motion.div key={u.id} {...cardMotion(i)}>
                <Link
                  href={ROUTES.MENU}
                  className="group flex h-full flex-col rounded-3xl border border-black/6 bg-white p-6 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] transition-shadow hover:shadow-xl"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex size-10 items-center justify-center rounded-2xl bg-[#1a3c34]/8">
                      <Gift className="size-5 text-[#1a3c34]" />
                    </span>
                    {u.endsAt && (
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                        {t("home_upgrade_until", { date: new Date(u.endsAt).toLocaleDateString("vi-VN") })}
                      </span>
                    )}
                  </div>
                  <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("home_upgrade_eyebrow")}</p>
                  <h3 className="mt-1 text-lg font-semibold text-foreground">{u.name}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-foreground/60">
                    {t(u.type === "upsize" ? "home_upgrade_desc_upsize" : "home_upgrade_desc_topping")}
                    {u.maxDrinkPrice > 0 && ` ${t("home_upgrade_max_price", { amount: fmtVnd(u.maxDrinkPrice) })}`}
                    {u.maxFreeValue > 0 && ` ${t("home_upgrade_max_value", { amount: fmtVnd(u.maxFreeValue) })}`}
                  </p>
                  {u.channels.length > 0 && (
                    <p className="mt-1.5 text-xs font-medium text-[#1a3c34]/70">
                      {t("home_upgrade_channels", {
                        list: u.channels
                          .map((c) => t(`home_upgrade_channel_${c}` as "home_upgrade_channel_delivery"))
                          .join(" · "),
                      })}
                    </p>
                  )}
                  <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-[#1a3c34] group-hover:underline">
                    {t("home_upgrade_cta")} <ArrowRight className="size-4" />
                  </span>
                </Link>
              </motion.div>
            ))}
          </div>
        )}

        {showSignup && (
          <motion.div {...cardMotion(0)} className="mb-4 sm:mb-5">
            <Link
              href={ROUTES.REGISTER}
              className="group flex flex-col gap-4 rounded-3xl bg-gradient-to-r from-[#e8f6ee] to-[#f0faf6] p-5 ring-1 ring-[#1a3c34]/10 transition-shadow hover:shadow-lg sm:flex-row sm:items-center sm:p-6"
            >
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#1a3c34] text-white">
                <Gift className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1a3c34]/60">{t("home_signup_eyebrow")}</span>
                <span className="mt-1 block text-lg font-semibold text-foreground">
                  {pointRate > 0
                    ? t("home_signup_title_value", { points: signupPoints, amount: fmtVnd(signupPoints * pointRate) })
                    : t("home_signup_title", { points: signupPoints })}
                </span>
                <span className="mt-0.5 block text-sm text-foreground/60">{t("home_signup_desc")}</span>
              </span>
              <span className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white transition-opacity group-hover:opacity-90 sm:self-auto">
                {t("home_signup_cta")} <ArrowRight className="size-4" />
              </span>
            </Link>
          </motion.div>
        )}
      </div>
    </RevealSection>
  );
}
