"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Truck, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { fetchGroupOrderConfig } from "@/services/group-order/api";
import { useFinePointer } from "@/hooks/useFinePointer";
import Image from "next/image";
import { usePromotionsQuery } from "@/services/promotions/hooks";
import { useFreeUpgradesQuery } from "@/services/free-upgrade/hooks";

export interface FigurineSlide {
  src: string;
  bg: string;
  glow: string;
  name: string;
  series: string;
  slug: string;
  description: string | { vi: string; en: string };
}

const SLIDES: FigurineSlide[] = [
  {
    src: "/images/matcha.png",
    bg: "#2f4a1c",
    glow: "#9cc56a",
    name: "Matcha Latte",
    series: "Matcha",
    slug: "/matcha-latte",
    description: {
      vi: "Bột matcha Nhật Bản thượng hạng kết hợp sữa tươi thanh trùng. Thơm mịn nồng nàn, ngọt dịu khó quên.",
      en: "Premium Japanese matcha powder blended with creamy fresh milk. Aromatic, smooth, and unforgettable.",
    },
  },
  {
    src: "/images/matcha-oreo.png",
    bg: "#35251a",
    glow: "#c9a27a",
    name: "Matcha OREO",
    series: "Mix OREO",
    slug: "/matcha-oreo-kem-cheese",
    description: {
      vi: "Matcha Nhật hoà quyện sữa tươi, lớp kem phô mai béo mịn và bánh OREO giòn tan. Thơm nồng, ngọt dịu khó quên.",
      en: "Japanese matcha with fresh milk, smooth cheese cream and crunchy OREO cookies. Aromatic, smooth, and unforgettable.",
    },
  },
  {
    src: "/images/suachua-vietquoc.png",
    bg: "#2c1b4f",
    glow: "#9b7ae0",
    name: "Sữa Chua Sấy Việt Quất",
    series: "Sữa chua Mix",
    slug: "/sua-chua-say-viet-quat-kem-cheese",
    description: {
      vi: "Sữa chua sấy giòn rụm hoà cùng vị chua thanh của việt quất tươi. Ngọt dịu, thơm nồng, khó quên.",
      en: "Crispy dried yogurt with the fresh tartness of blueberries. Sweet, aromatic, and unforgettable.",
    },
  },
];

const INTERVAL_MS = 6000;
const N = SLIDES.length;
const EASE = [0.22, 1, 0.36, 1] as const;

const GRAIN_SVG_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='200' height='200' filter='url(%23n)' opacity='0.08'/%3E%3C/svg%3E")`;

/** Lớp kính dùng chung: nền mờ + viền sáng mảnh phía trên như mép kính bắt sáng. */
const GLASS =
  "bg-white/[0.12] ring-1 ring-inset ring-white/15 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28)] lg:bg-white/[0.08] lg:backdrop-blur-xl lg:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28),0_30px_80px_-30px_rgba(0,0,0,0.55)]";

export default function HeroSection() {
  const t = useTranslations();
  const locale = useLocale();
  const reduceMotion = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const inView = useInView(sectionRef, { amount: 0.3 });
  const touchStart = useRef<[number, number] | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const elapsedRef = useRef(0);
  const slide = SLIDES[index];

  const { data: group } = useQuery({
    queryKey: ["group-order", "public-config"],
    queryFn: fetchGroupOrderConfig,
    staleTime: 5 * 60 * 1000,
  });
  const percentTiers = (group?.discountTiers ?? []).filter((x) => x.discountType === "percent");
  const groupMax = group?.isEnabled && percentTiers.length ? Math.max(...percentTiers.map((x) => x.discountValue)) : null;

  // Badge chiến dịch: ưu tiên ưu đãi free upsize/topping, sau đó đến chiến dịch tích điểm.
  const { data: promotions } = usePromotionsQuery();
  const { data: upgrades = [] } = useFreeUpgradesQuery();
  const badge = upgrades[0]?.name ?? promotions?.campaign?.name ?? null;

  const goTo = useCallback((i: number) => {
    elapsedRef.current = 0;
    setIndex(((i % N) + N) % N);
  }, []);

  // useEffect autoplay + useEffect preload ảnh: giữ nguyên như cũ

  const description = typeof slide.description === "string"
    ? slide.description
    : slide.description[locale as "vi" | "en"] || slide.description.en;

  return (
    <section
      id="hero-section"
      ref={sectionRef}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setPaused(true); }}
      onPointerLeave={() => setPaused(false)}
      onTouchStart={(e) => { touchStart.current = [e.touches[0].clientX, e.touches[0].clientY]; }}
      onTouchEnd={(e) => {
        const s = touchStart.current;
        touchStart.current = null;
        if (!s) return;
        const dx = e.changedTouches[0].clientX - s[0];
        const dy = e.changedTouches[0].clientY - s[1];
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) goTo(index + (dx < 0 ? 1 : -1));
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") goTo(index + 1);
        if (e.key === "ArrowLeft") goTo(index - 1);
      }}
      style={{ backgroundColor: slide.bg, transition: "background-color 800ms cubic-bezier(0.4,0,0.2,1)" }}
      className="relative w-full overflow-hidden"
      aria-roledescription="carousel"
    >
      <div className="relative mx-auto max-w-[72rem] px-5 pb-12 pt-24 lg:px-8 lg:pb-16 xl:max-w-[84rem] 2xl:max-w-[96rem]">
        {/* ── Badge chiến dịch: luôn nằm trên cùng, giữ chỗ sẵn để không giật layout ── */}
        <div className="flex min-h-9 items-center justify-center lg:justify-start">
          {badge ? (
            <motion.button
              type="button"
              onClick={() =>
                document.getElementById("perks")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" })
              }
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="group inline-flex max-w-full items-center gap-2.5 rounded-full bg-white py-1.5 pl-1.5 pr-4 text-[13px] font-semibold text-[#1a3c34] shadow-sm transition-transform hover:-translate-y-0.5"
            >
              <span className="shrink-0 rounded-full bg-[#1a3c34] px-2.5 py-1 text-[11px] font-bold text-white">
                {t("home_upgrade_eyebrow")}
              </span>
              <span className="truncate">{badge}</span>
              <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </motion.button>
          ) : (
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">{t("hero_eyebrow")}</p>
          )}
        </div>

        <div className="mt-6 grid items-center gap-10 lg:min-h-[min(80svh,780px)] lg:grid-cols-2 lg:gap-12">
          {/* ── Sân khấu: đĩa màu phẳng + ly nhô lên + thẻ thông tin ── */}
          <div className="relative order-1 mx-auto w-full max-w-[300px] sm:max-w-[420px] lg:order-2 lg:max-w-[500px] 2xl:max-w-[560px]">
            <div className="relative aspect-square">
              <div
                aria-hidden
                className="absolute left-1/2 top-[14%] aspect-square w-[84%] -translate-x-1/2 rounded-full opacity-90"
                style={{ backgroundColor: slide.glow, transition: "background-color 800ms cubic-bezier(0.4,0,0.2,1)" }}
              />
              <div aria-hidden className="absolute left-1/2 top-[6%] aspect-square w-[98%] -translate-x-1/2 rounded-full border border-white/15" />
              <div className="absolute inset-x-[8%] -top-[2%] bottom-[20%]">
                <div aria-hidden className="absolute inset-x-[22%] bottom-[2%] h-6 bg-[radial-gradient(closest-side,rgba(0,0,0,0.35),transparent)]" />
                {/* preload ảnh slide kế tiếp */}
                <Image src={SLIDES[(index + 1) % N].src} alt="" fill sizes="(min-width:1024px) 500px, 300px" aria-hidden className="pointer-events-none opacity-0" />
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={slide.src}
                    className="absolute inset-0"
                    initial={{ opacity: 0, y: 40, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -24, scale: 0.96 }}
                    transition={{ duration: 0.6, ease: EASE }}
                  >
                    <motion.div
                      className="relative size-full"
                      animate={reduceMotion || !inView ? undefined : { y: [0, -8, 0] }}
                      transition={reduceMotion || !inView ? undefined : { duration: 5, ease: "easeInOut", repeat: Infinity }}
                    >
                      <Image
                        src={slide.src}
                        alt={slide.name}
                        fill
                        priority={index === 0}
                        sizes="(min-width:1024px) 500px, 300px"
                        draggable={false}
                        className="select-none object-contain"
                      />
                    </motion.div>
                  </motion.div>
                </AnimatePresence>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.slug}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3, ease: EASE }}
                  className="absolute bottom-0 left-0 w-[min(100%,260px)] rounded-2xl bg-white p-4 text-[#1a3c34] shadow-[0_16px_40px_-16px_rgba(0,0,0,0.5)] sm:-left-4"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#1a3c34]/55">{slide.series}</p>
                  <p className="mt-1 text-base font-semibold leading-snug">{slide.name}</p>
                  <p className="mt-1 hidden text-xs leading-relaxed text-[#1a3c34]/60 line-clamp-2 sm:block">{description}</p>
                  <Link
                    href={`${ROUTES.MENU}${slide.slug}`}
                    className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-semibold hover:underline"
                  >
                    {t("hero_featured_cta")} <ArrowUpRight className="size-4" />
                  </Link>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* ── Nội dung ── */}
          <div className="order-2 text-center lg:order-1 lg:text-left">
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE }}
              className="text-[2.6rem] font-bold leading-[1.05] tracking-[-0.03em] text-white sm:text-6xl lg:text-[4.25rem] 2xl:text-[5rem]"
            >
              {t("hero_title_1")}
              <br />
              <span style={{ color: slide.glow, transition: "color 800ms cubic-bezier(0.4,0,0.2,1)" }}>
                {t("hero_title_2")}
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1, ease: EASE }}
              className="mx-auto mt-5 max-w-md text-base leading-relaxed text-white/70 lg:mx-0 2xl:max-w-lg 2xl:text-lg"
            >
              {t("hero_subtitle")}
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, ease: EASE }}
              className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start"
            >
              <Link
                href={ROUTES.MENU}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold text-[#1a3c34] transition-opacity hover:opacity-90"
              >
                {t("hero_cta_menu")}
                <ArrowRight className="size-4" />
              </Link>
              {group?.isEnabled && (
                <Link
                  href={ROUTES.GROUP_ORDERS}
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-white/30 px-6 text-[15px] font-semibold text-white transition-colors hover:bg-white/10"
                >
                  <Users className="size-4" />
                  {t("hero_cta_group")}
                  {groupMax !== null && (
                    <span className="rounded-full bg-[#99d6b3] px-2 py-0.5 text-[11px] font-bold text-[#1a3c34]">-{groupMax}%</span>
                  )}
                </Link>
              )}
            </motion.div>

            {/* Điều khiển: 2 mũi tên + thanh tiến trình tự chạy */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.26, ease: EASE }}
              className="mt-10 flex items-center justify-center gap-5 lg:justify-start"
            >
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => goTo(index - 1)}
                  aria-label={locale === "en" ? "Previous" : "Món trước"}
                  className="flex size-12 items-center justify-center rounded-full border border-white/30 text-white transition-colors hover:bg-white hover:text-[#1a3c34]"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={() => goTo(index + 1)}
                  aria-label={locale === "en" ? "Next" : "Món tiếp"}
                  className="flex size-12 items-center justify-center rounded-full border border-white/30 text-white transition-colors hover:bg-white hover:text-[#1a3c34]"
                >
                  <ChevronRight className="size-5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5" aria-hidden>
                {SLIDES.map((s, i) => (
                  <span key={s.slug} className="h-0.5 w-8 overflow-hidden rounded-full bg-white/20">
                    <span
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      className="block size-full origin-left bg-white will-change-transform"
                      style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
                    />
                  </span>
                ))}
              </div>

              <span className="text-xs font-semibold tabular-nums text-white/60">
                {String(index + 1).padStart(2, "0")} / {String(N).padStart(2, "0")}
              </span>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}