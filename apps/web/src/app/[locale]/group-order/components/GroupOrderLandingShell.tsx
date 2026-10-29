"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence, useInView } from "motion/react";
import {
  ArrowRight, Check, CheckCircle2, ChevronDown, Crown, CupSoda, FileSpreadsheet, Gift, Loader2,
  MessageCircle, PauseCircle, QrCode, Share2, ShieldCheck, ShoppingBag, Sparkles, Timer, Users, Users2,
  Wallet, Zap,
} from "lucide-react";
import { Button } from "@heroui/react";
import { ROUTES } from "@/lib/routes";
import { useAuthStore } from "@/store/auth-store";
import { fetchGroupOrderConfig, type GroupDiscountTier, type GroupOrderConfig } from "@/services/group-order/api";
import { fetchMyGroupOrderSessions } from "@/services/group-order/api";
import { useTranslations } from "next-intl";
import { CreateGroupOrderModal } from "@/components/group-order/CreateGroupOrderModal";
import { StoreClosedDialog } from "@/components/common/StoreClosedDialog";

const fmtVnd = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";

const reveal = (i = 0) => ({
  initial: { opacity: 0, y: 14 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-48px" },
  transition: { delay: i * 0.07 },
});

// ─── Animated counter ──────────────────────────────────────────────────────────

function CountUp({ to, suffix = "" }: { to: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!inView) return;
    let raf: number;
    const start = performance.now();
    const duration = 1000;
    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      setVal(Math.round((1 - Math.pow(1 - t, 3)) * to));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to]);
  return <span ref={ref} className="tabular-nums">{val}{suffix}</span>;
}

function fmtExpiry(minutes: number, locale: string): string {
  if (minutes >= 60 && minutes % 60 === 0) {
    const h = minutes / 60;
    return locale === "vi" ? `${h} giờ` : `${h} hour${h !== 1 ? "s" : ""}`;
  }
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return locale === "vi" ? `${h} giờ ${m} phút` : `${h}h ${m}m`;
  }
  return locale === "vi" ? `${minutes} phút` : `${minutes} min`;
}

function tierValue(tier: Pick<GroupDiscountTier, "discountType" | "discountValue">) {
  return tier.discountType === "percent" ? `-${tier.discountValue}%` : `-${fmtVnd(tier.discountValue)}`;
}

function SectionHead({ eyebrow, title, desc, light }: { eyebrow: string; title: string; desc?: string; light?: boolean }) {
  return (
    <motion.div {...reveal()} className="mx-auto mb-10 max-w-2xl text-center">
      <p className={`text-[10px] font-semibold uppercase tracking-[0.2em] ${light ? "text-white/45" : "text-muted"}`}>{eyebrow}</p>
      <h2 className={`mt-2 text-2xl font-semibold tracking-[-0.3px] sm:text-[28px] ${light ? "text-white" : "text-foreground"}`}>{title}</h2>
      {desc && <p className={`mt-3 text-sm leading-relaxed ${light ? "text-white/60" : "text-foreground/55"}`}>{desc}</p>}
    </motion.div>
  );
}

// ─── Hero illustration: một nhóm đang đặt ─────────────────────────────────────

function HeroGroupMock({ discountLabel, showReward }: { discountLabel: string | null; showReward: boolean }) {
  const t = useTranslations();
  const members = [
    { name: "Minh", items: 2, host: true },
    { name: "Lan", items: 1 },
    { name: "Huy", items: 2 },
    { name: "Thảo", items: 1 },
  ];
  return (
    <motion.div
      initial={{ opacity: 0, y: 20, rotate: -1 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ delay: 0.25, duration: 0.6 }}
      className="relative mx-auto w-full max-w-sm"
    >
      <div className="rounded-3xl bg-white p-5 pb-10 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("gl_mock_eyebrow")}</p>
            <p className="mt-0.5 text-base font-semibold text-foreground">{t("gl_mock_title")}</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
            <Crown className="size-3" /> {t("group_host_pays")}
          </span>
        </div>
        <ul className="mt-4 space-y-2">
          {members.map((m, i) => (
            <motion.li
              key={m.name}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.45 + i * 0.07 }}
              className="flex items-center gap-2.5 rounded-2xl bg-[#f7f7f7] px-3 py-2"
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-[#1a3c34]/10 text-xs font-bold text-[#1a3c34]">{m.name[0]}</span>
              <span className="flex-1 text-sm font-medium text-foreground">
                {m.name}
                {m.host && <Crown className="ml-1 inline size-3 text-amber-500" />}
              </span>
              <span className="text-xs text-foreground/50">{t("gl_mock_items", { count: m.items })}</span>
              <CheckCircle2 className="size-4 text-emerald-600" />
            </motion.li>
          ))}
        </ul>
        <div className="mt-4 space-y-1.5 border-t border-black/6 pt-3 text-sm">
          {discountLabel && (
            <div className="flex justify-between text-emerald-700">
              <span>{t("group_group_discount_label")}</span>
              <span className="font-semibold tabular-nums">{discountLabel}</span>
            </div>
          )}
          {showReward && (
            <div className="flex justify-between text-emerald-700">
              <span className="flex items-center gap-1"><Gift className="size-3.5" />{t("group_host_reward_line")}</span>
              <span className="font-semibold">0đ</span>
            </div>
          )}
        </div>
      </div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.85 }}
        className="absolute -bottom-6 -left-4 flex items-center gap-2 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_12px_30px_-12px_rgba(0,0,0,0.4)] ring-1 ring-black/6 sm:-left-8"
      >
        <span className="flex size-8 items-center justify-center rounded-xl bg-[#1a3c34] text-white"><QrCode className="size-4" /></span>
        <span>
          <span className="block text-[11px] text-foreground/55">{t("gl_mock_collect_label")}</span>
          <span className="block text-sm font-semibold text-foreground">{t("gl_mock_collect_value")}</span>
        </span>
      </motion.div>
    </motion.div>
  );
}

// ─── Host perks ────────────────────────────────────────────────────────────────

function PerkCard({ index, icon, eyebrow, title, body, bullets, highlight, children }: {
  index: number; icon: React.ReactNode; eyebrow: string; title: string; body: string;
  bullets: string[]; highlight?: boolean; children?: React.ReactNode;
}) {
  return (
    <motion.div
      {...reveal(index)}
      className={`flex flex-col rounded-3xl border p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6 ${highlight ? "border-[#1a3c34]/20 bg-gradient-to-b from-[#f0faf6] to-white" : "border-black/6 bg-white"}`}
    >
      <div className={`flex size-12 items-center justify-center rounded-2xl ${highlight ? "bg-[#1a3c34] text-white" : "bg-[#1a3c34]/8 text-[#1a3c34]"}`}>
        {icon}
      </div>
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{eyebrow}</p>
      <h3 className="mt-1 text-lg font-semibold tracking-[-0.1px] text-foreground">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-foreground/60">{body}</p>
      {children}
      <ul className="mt-auto space-y-2 pt-5">
        {bullets.map((b) => (
          <li key={b} className="flex items-start gap-2 text-[13px] text-foreground/75">
            <Check className="mt-0.5 size-3.5 shrink-0 text-[#5a8f7a]" />
            {b}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

function ShareSwitchDemo() {
  const t = useTranslations();
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setOn((v) => !v)}
      className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl bg-[#f7f7f7] px-4 py-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-foreground">{t("group_share_discount_title")}</span>
        <span className="block text-xs text-foreground/55">{on ? t("gl_switch_on") : t("gl_switch_off")}</span>
      </span>
      <span className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${on ? "bg-[#1a3c34]" : "bg-black/15"}`}>
        <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
      </span>
    </button>
  );
}

// ─── FAQ ───────────────────────────────────────────────────────────────────────

function FaqItem({ q, a, index }: { q: string; a: string; index: number }) {
  const [open, setOpen] = useState(index === 0);
  return (
    <motion.div {...reveal(index)} className="rounded-3xl border border-black/6 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6"
      >
        <span className="text-[15px] font-semibold text-foreground">{q}</span>
        <ChevronDown className={`size-4 shrink-0 text-foreground/40 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <p className="px-5 pb-5 text-sm leading-relaxed text-foreground/60 sm:px-6">{a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── Main shell ────────────────────────────────────────────────────────────────

export function GroupOrderLandingShell() {
  const t = useTranslations();
  const router = useRouter();
  const locale = typeof window !== "undefined"
    ? (document.documentElement.lang || "vi")
    : "vi";
  const accessToken = useAuthStore((s) => s.accessToken);
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [tiers, setTiers] = useState<GroupDiscountTier[]>([]);
  const [expiryMinutes, setExpiryMinutes] = useState(120);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [limitMembers, setLimitMember] = useState(0);
  const [isEnabled, setIsEnabled] = useState(true);
  const [hostReward, setHostReward] = useState<GroupOrderConfig["hostReward"] | null>(null);
  const [storeClosedInfo, setStoreClosedInfo] = useState<{ code: string } | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    fetchMyGroupOrderSessions()
      .then((list) => setHasActiveSession(list.length > 0))
      .catch(() => { });
  }, [accessToken]);

  useEffect(() => {
    fetchGroupOrderConfig()
      .then((cfg) => {
        setTiers(cfg.discountTiers);
        setIsEnabled(cfg.isEnabled);
        setHostReward(cfg.hostReward?.isEnabled ? cfg.hostReward : null);
        if (cfg.expiryMinutes) setExpiryMinutes(cfg.expiryMinutes);
        setLimitMember(cfg.limitParticipants);
      })
      .catch(() => { })
      .finally(() => setConfigLoaded(true));
  }, []);

  const handleCreatePress = () => {
    if (!isEnabled) return;
    if (!accessToken) {
      router.push(`${ROUTES.LOGIN}?redirect=/group-order`);
      return;
    }
    setShowModal(true);
  };

  const sorted = [...tiers].sort((a, b) => a.minParticipants - b.minParticipants || a.minSubtotal - b.minSubtotal);
  const percentTiers = tiers.filter((x) => x.discountType === "percent");
  const maxDiscount = percentTiers.length > 0 ? Math.max(...percentTiers.map((x) => x.discountValue)) : null;
  const bestTier = sorted.length ? sorted[sorted.length - 1] : null;
  const hasDiscount = configLoaded && sorted.length > 0;
  const rewardCap = hostReward && hostReward.maxRetailPrice > 0 ? fmtVnd(hostReward.maxRetailPrice) : null;
  const rewardCondition = hostReward
    ? hostReward.minSubtotal > 0
      ? t("gl_reward_cond_both", { count: hostReward.minParticipants, amount: fmtVnd(hostReward.minSubtotal) })
      : t("gl_reward_cond_people", { count: hostReward.minParticipants })
    : "";

  const createButton = (size: "lg" | "md") =>
    configLoaded && !isEnabled ? (
      <div className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white/70">
        <PauseCircle className="size-4.5 shrink-0" />
        {t("gl_paused")}
      </div>
    ) : (
      <Button
        isDisabled={!isEnabled}
        className={`inline-flex items-center gap-2.5 rounded-full bg-white font-semibold text-[#1a3c34] shadow-[0_8px_32px_-8px_rgba(0,0,0,0.3)] hover:opacity-95 disabled:opacity-50 ${size === "lg" ? "h-14 px-8 text-base" : "h-12 px-7 text-[15px]"}`}
        onPress={handleCreatePress}
      >
        <Users className="size-5" />
        {accessToken ? t("create_group_order_now") : t("login_to_create_group_order")}
        <ArrowRight className="size-4.5" />
      </Button>
    );

  const heroChips: Array<{ icon: React.ReactNode; label: string }> = [
    ...(maxDiscount !== null ? [{ icon: <Zap className="size-3.5" />, label: t("gl_chip_discount", { value: maxDiscount }) }] : []),
    ...(hostReward ? [{ icon: <Gift className="size-3.5" />, label: t("gl_chip_reward") }] : []),
    { icon: <QrCode className="size-3.5" />, label: t("gl_chip_collect") },
  ];

  const STEPS = [
    { Icon: Sparkles, title: t("gl_step1_title"), desc: t("gl_step1_desc") },
    { Icon: Share2, title: t("gl_step2_title"), desc: t("gl_step2_desc") },
    { Icon: ShoppingBag, title: t("gl_step3_title"), desc: t("gl_step3_desc") },
    { Icon: Wallet, title: t("gl_step4_title"), desc: hasDiscount ? t("gl_step4_desc") : t("gl_step4_desc_no_discount") },
  ];

  const FEATURES = [
    { Icon: Zap, title: t("feature_realtime_title"), desc: t("feature_realtime_desc") },
    { Icon: MessageCircle, title: t("gl_feature_chat_title"), desc: t("gl_feature_chat_desc") },
    { Icon: ShieldCheck, title: t("feature_fraud_title"), desc: t("feature_fraud_desc") },
    { Icon: Timer, title: t("feature_expiry_title", { time: fmtExpiry(expiryMinutes, locale) }), desc: t("feature_expiry_desc") },
  ];

  const FAQ = [
    hostReward
      ? { q: t("gl_faq_reward_q"), a: rewardCap ? t("gl_faq_reward_a", { amount: rewardCap }) : t("gl_faq_reward_a_any") }
      : null,
    hasDiscount ? { q: t("gl_faq_discount_q"), a: t("gl_faq_discount_a") } : null,
    { q: t("gl_faq_collect_q"), a: t("gl_faq_collect_a") },
    { q: t("gl_faq_points_q"), a: t("gl_faq_points_a") },
  ].filter((x): x is { q: string; a: string } => !!x);

  return (
    <>
      <StoreClosedDialog
        open={!!storeClosedInfo}
        code={storeClosedInfo?.code ?? null}
        onClose={() => setStoreClosedInfo(null)}
      />
      <AnimatePresence>
        {showModal && <CreateGroupOrderModal onStoreClosed={setStoreClosedInfo} onClose={() => setShowModal(false)} hasActiveSession={hasActiveSession} />}
      </AnimatePresence>

      {/* ── Hero ── */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#1a3c34] via-[#1e4438] to-[#112a21] px-5 pb-20 pt-14 sm:pb-24 sm:pt-20">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-24 -top-24 size-72 rounded-full bg-white/[0.03] blur-3xl" />
          <div className="absolute -bottom-16 left-1/4 size-96 rounded-full bg-[#99d6b3]/[0.06] blur-3xl" />
          <div className="absolute inset-0 opacity-[0.015]"
            style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "40px 40px" }}
          />
        </div>

        <div className="relative mx-auto grid max-w-[72rem] items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="text-center lg:text-left">
            <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45"
            >
              {t("group_order_badge")}
            </motion.p>
            <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.5 }}
              className="mt-3 text-4xl font-bold tracking-tight text-white sm:text-5xl"
            >
              {hasDiscount ? t("group_order_headline_1") : t("group_order_headline_1_no_discount")}
              <br />
              <span className="text-[#99d6b3]">
                {hasDiscount ? t("group_order_headline_2") : t("group_order_headline_2_no_discount")}
              </span>
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="mx-auto mt-4 max-w-md text-base leading-relaxed text-white/60 lg:mx-0"
            >
              {t("gl_hero_sub")}
            </motion.p>

            <motion.ul initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.22 }}
              className="mt-6 flex flex-wrap justify-center gap-2 lg:justify-start"
            >
              {heroChips.map((c) => (
                <li key={c.label} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-[13px] font-semibold text-white ring-1 ring-white/15">
                  <span className="text-[#99d6b3]">{c.icon}</span>
                  {c.label}
                </li>
              ))}
            </motion.ul>

            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }} className="mt-8 flex flex-col items-center gap-3 lg:items-start"
            >
              {createButton("lg")}
              <p className="text-xs text-white/40">
                {accessToken ? t("group_order_cta_note") : t("login_to_create_group_order_note")}
              </p>
            </motion.div>

            {configLoaded && (
              <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.38 }}
                className="mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-center lg:text-left"
              >
                {[
                  { label: t("max_discount_label"), value: maxDiscount !== null ? <CountUp to={maxDiscount} suffix="%" /> : "—" },
                  {
                    label: t("limit_persons"),
                    value: limitMembers > 0
                      ? <span className="inline-flex items-center gap-1.5"><Users2 className="size-5" /><CountUp to={limitMembers} /></span>
                      : "∞",
                  },
                  { label: t("time_limit_label"), value: fmtExpiry(expiryMinutes, locale) },
                ].map((s) => (
                  <div key={s.label}>
                    <dd className="text-xl font-bold text-white sm:text-2xl">{s.value}</dd>
                    <dt className="mt-0.5 text-[11px] text-white/45">{s.label}</dt>
                  </div>
                ))}
              </motion.dl>
            )}
          </div>

          <div className="hidden pb-6 sm:block">
            <HeroGroupMock discountLabel={bestTier ? tierValue(bestTier) : null} showReward={!!hostReward} />
          </div>
        </div>

        <div className="absolute bottom-0 left-0 right-0">
          <svg viewBox="0 0 1440 40" fill="none" className="w-full">
            <path d="M0 40 C360 0 1080 0 1440 40 L1440 40 L0 40Z" fill="white" />
          </svg>
        </div>
      </section>

      {/* ── Host perks ── */}
      <section className="px-5 py-12 sm:py-16">
        <div className="mx-auto max-w-[72rem]">
          <SectionHead eyebrow={t("gl_perks_eyebrow")} title={t("gl_perks_title")} desc={t("gl_perks_desc")} />
          <div className={`grid gap-4 sm:gap-5 ${hostReward ? "lg:grid-cols-3" : "md:grid-cols-2"}`}>
            {hostReward && (
              <PerkCard
                index={0}
                highlight
                icon={<CupSoda className="size-6" />}
                eyebrow={t("gl_perk_reward_eyebrow")}
                title={t("gl_perk_reward_title")}
                body={t("gl_perk_reward_body", { condition: rewardCondition })}
                bullets={[
                  rewardCap ? t("gl_perk_reward_b1", { amount: rewardCap }) : t("gl_perk_reward_b1_any"),
                  t("gl_perk_reward_b2"),
                  t("gl_perk_reward_b3"),
                ]}
              />
            )}
            <PerkCard
              index={1}
              icon={<Sparkles className="size-6" />}
              eyebrow={t("gl_perk_share_eyebrow")}
              title={t("gl_perk_share_title")}
              body={t("gl_perk_share_body")}
              bullets={[t("gl_perk_share_b1"), t("gl_perk_share_b2")]}
            >
              <ShareSwitchDemo />
            </PerkCard>
            <PerkCard
              index={2}
              icon={<QrCode className="size-6" />}
              eyebrow={t("gl_perk_collect_eyebrow")}
              title={t("gl_perk_collect_title")}
              body={t("gl_perk_collect_body")}
              bullets={[t("gl_perk_collect_b1"), t("gl_perk_collect_b2"), t("gl_perk_collect_b3")]}
            >
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#f7f7f7] px-4 py-3">
                <FileSpreadsheet className="size-5 shrink-0 text-[#1a3c34]" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-foreground">{t("gl_sheet_demo_title")}</p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/6">
                    <div className="h-full w-3/4 rounded-full bg-[#1a3c34]" />
                  </div>
                </div>
                <span className="text-xs font-semibold tabular-nums text-[#1a3c34]">3/4</span>
              </div>
            </PerkCard>
          </div>
        </div>
      </section>

      {/* ── Discount ladder — ẩn khi admin chưa bật bậc nào ── */}
      {(!configLoaded || sorted.length > 0) && (
        <section className="bg-surface-soft px-5 py-12 sm:py-16">
          <div className="mx-auto max-w-[72rem]">
            <SectionHead eyebrow={t("group_discount_eyebrow")} title={t("more_members_more_discount")} desc={t("gl_ladder_desc")} />
            {!configLoaded ? (
              <div className="flex h-32 items-center justify-center">
                <Loader2 className="size-6 animate-spin text-foreground/25" />
              </div>
            ) : (
              <>
                <div className={`grid gap-4 sm:gap-5 ${sorted.length >= 4 ? "sm:grid-cols-2 lg:grid-cols-4" : sorted.length === 3 ? "md:grid-cols-3" : sorted.length === 2 ? "sm:grid-cols-2" : ""} ${sorted.length === 1 ? "mx-auto max-w-sm" : ""}`}>
                  {sorted.map((tier, i) => {
                    const best = i === sorted.length - 1 && sorted.length > 1;
                    return (
                      <motion.div
                        key={tier.id}
                        {...reveal(i)}
                        className={`relative flex flex-col rounded-3xl p-5 sm:p-6 ${best ? "bg-[#1a3c34] text-white shadow-[0_16px_40px_-16px_rgba(26,60,52,0.6)]" : "border border-black/6 bg-white shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)]"}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={`text-[10px] font-semibold uppercase tracking-[0.2em] ${best ? "text-white/50" : "text-muted"}`}>
                            {t("gl_ladder_step", { n: i + 1 })}
                          </span>
                          {best && (
                            <span className="rounded-full bg-[#99d6b3] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#1a3c34]">{t("best")}</span>
                          )}
                        </div>
                        <p className={`mt-4 text-4xl font-bold tracking-tight tabular-nums ${best ? "text-white" : "text-[#1a3c34]"}`}>{tierValue(tier)}</p>
                        {tier.discountType === "percent" && tier.maxDiscountAmount > 0 && (
                          <p className={`mt-1 text-xs ${best ? "text-white/55" : "text-foreground/50"}`}>{t("gl_ladder_cap", { amount: fmtVnd(tier.maxDiscountAmount) })}</p>
                        )}
                        <div className={`mt-5 space-y-1.5 border-t pt-4 text-sm ${best ? "border-white/15 text-white/80" : "border-black/6 text-foreground/70"}`}>
                          <p className="flex items-center gap-2"><Users className="size-4 shrink-0" />{t("tier_min_members", { count: tier.minParticipants })}</p>
                          {tier.minSubtotal > 0 && (
                            <p className="flex items-center gap-2"><ShoppingBag className="size-4 shrink-0" />{t("gl_ladder_subtotal", { amount: fmtVnd(tier.minSubtotal) })}</p>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
                <motion.div {...reveal(sorted.length)} className="mx-auto mt-6 flex max-w-2xl flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-foreground/55">
                  {[t("auto_applied"), t("no_code_needed"), t("gl_ladder_note_items")].map((x) => (
                    <span key={x} className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-[#5a8f7a]" />{x}</span>
                  ))}
                </motion.div>
              </>
            )}
          </div>
        </section>
      )}

      {/* ── How it works ── */}
      <section className="px-5 py-12 sm:py-16">
        <div className="mx-auto max-w-[72rem]">
          <SectionHead eyebrow={t("how_it_works_eyebrow")} title={t("only_4_steps")} />
          <ol className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <motion.li key={step.title} {...reveal(i)}
                className="relative flex flex-col gap-4 rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.06)] sm:p-6"
              >
                <div className="flex items-center justify-between">
                  <div className="flex size-11 items-center justify-center rounded-2xl bg-[#1a3c34]/8">
                    <step.Icon className="size-5 text-[#1a3c34]" />
                  </div>
                  <span className="text-3xl font-bold tabular-nums text-black/[0.06]">{String(i + 1).padStart(2, "0")}</span>
                </div>
                <div>
                  <p className="text-base font-semibold text-foreground">{step.title}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-foreground/55">{step.desc}</p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Two ways to pay ── */}
      <section className="bg-surface-soft px-5 py-12 sm:py-16">
        <div className="mx-auto max-w-[72rem]">
          <SectionHead eyebrow={t("gl_pay_eyebrow")} title={t("gl_pay_title")} desc={t("gl_pay_desc")} />
          <div className="mx-auto grid max-w-4xl gap-4 sm:gap-5 md:grid-cols-2">
            {[
              {
                Icon: Crown,
                badge: "bg-amber-50 text-amber-700 ring-amber-200",
                title: t("group_host_pays"),
                desc: t("gl_pay_host_desc"),
                bullets: [t("gl_pay_host_b1"), t("gl_pay_host_b2"), t("gl_pay_host_b3")],
              },
              {
                Icon: Users,
                badge: "bg-[#f0faf6] text-[#1a3c34] ring-[#1a3c34]/20",
                title: t("group_split_pay"),
                desc: t("gl_pay_split_desc"),
                bullets: [t("gl_pay_split_b1"), t("gl_pay_split_b2"), t("gl_pay_split_b3")],
              },
            ].map((m, i) => (
              <motion.div key={m.title} {...reveal(i)} className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${m.badge}`}>
                  <m.Icon className="size-3.5" /> {m.title}
                </span>
                <p className="mt-4 text-sm leading-relaxed text-foreground/65">{m.desc}</p>
                <ul className="mt-4 space-y-2.5 border-t border-black/6 pt-4">
                  {m.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2 text-sm text-foreground/80">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#5a8f7a]" />
                      {b}
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section className="px-5 py-12 sm:py-16">
        <div className="mx-auto max-w-[72rem]">
          <SectionHead eyebrow={t("why_group_order_eyebrow")} title={t("new_way_to_order")} />
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
            {FEATURES.map((f, i) => (
              <motion.div key={f.title} {...reveal(i)} className="flex flex-col gap-3 rounded-3xl border border-black/6 bg-white p-5">
                <div className="flex size-10 items-center justify-center rounded-xl bg-[#1a3c34]/8">
                  <f.Icon className="size-4.5 text-[#1a3c34]" />
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-foreground">{f.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-foreground/55">{f.desc}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── FAQ — chờ cấu hình để danh sách câu hỏi không đổi sau khi đã render ── */}
      {configLoaded && (<section className="px-5 pb-12 sm:pb-16">
        <div className="mx-auto max-w-3xl">
          <SectionHead eyebrow={t("gl_faq_eyebrow")} title={t("gl_faq_title")} />
          <div className="space-y-3">
            {FAQ.map((f, i) => <FaqItem key={f.q} q={f.q} a={f.a} index={i} />)}
          </div>
        </div>
      </section>)}

      {/* ── Final CTA ── */}
      <section className="px-5 pb-16 sm:pb-20">
        <div className="mx-auto max-w-[72rem]">
          <motion.div {...reveal()}
            className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1a3c34] to-[#0f2820] px-6 py-14 text-center sm:px-8"
          >
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute -right-12 -top-12 size-52 rounded-full bg-white/[0.03] blur-3xl" />
              <div className="absolute -bottom-12 -left-12 size-52 rounded-full bg-[#99d6b3]/[0.05] blur-3xl" />
            </div>
            <div className="relative">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">{t("ready_yet")}</p>
              <h2 className="mt-2 text-2xl font-semibold text-white sm:text-[28px]">{t("order_as_group")}</h2>
              <p className="mx-auto mt-3 max-w-md text-sm text-white/60">
                {hostReward ? t("gl_final_desc_reward") : hasDiscount ? t("group_order_final_desc") : t("group_order_final_desc_no_discount")}
              </p>
              <div className="mt-7 flex justify-center">
                {createButton("md")}
              </div>
            </div>
          </motion.div>
        </div>
      </section>
    </>
  );
}
