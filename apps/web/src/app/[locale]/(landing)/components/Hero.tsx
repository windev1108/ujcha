"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Truck, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { fetchGroupOrderConfig } from "@/services/group-order/api";

export interface FigurineSlide {
  src: string;
  bg: string;
  name: string;
  series: string;
  slug: string;
  description: string | { vi: string; en: string };
}

const SLIDES: FigurineSlide[] = [
  {
    src: "/images/matcha.png",
    bg: "#3f5220",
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
    bg: "#3e2c1f",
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
    bg: "#34205c",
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

const GRAIN_SVG_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='200' height='200' filter='url(%23n)' opacity='0.08'/%3E%3C/svg%3E")`;

/** Vòng chữ xoay quanh sân khấu sản phẩm. */
function TextRing({ text, spin }: { text: string; spin: boolean }) {
  return (
    <motion.svg
      viewBox="0 0 200 200"
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full"
      animate={spin ? { rotate: 360 } : undefined}
      transition={spin ? { duration: 48, ease: "linear", repeat: Infinity } : undefined}
    >
      <defs>
        <path id="hero-ring" d="M100,100 m-88,0 a88,88 0 1,1 176,0 a88,88 0 1,1 -176,0" />
      </defs>
      <text className="fill-white/35 text-[7.2px] font-semibold uppercase" style={{ letterSpacing: "0.32em" }}>
        {/* Lặp 2 lần để chữ phủ kín cả vòng tròn */}
        <textPath href="#hero-ring">{text + text}</textPath>
      </text>
    </motion.svg>
  );
}

export default function HeroSection() {
  const t = useTranslations();
  const locale = useLocale();
  const reduceMotion = useReducedMotion();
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

  const goTo = useCallback((i: number) => {
    elapsedRef.current = 0;
    setIndex(((i % N) + N) % N);
  }, []);

  // Tự chuyển slide; thanh tiến trình cập nhật trực tiếp qua ref để không render lại mỗi khung hình.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (!paused) elapsedRef.current += dt;
      const p = Math.min(1, elapsedRef.current / INTERVAL_MS);
      barRefs.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleX(${i < index ? 1 : i === index ? p : 0})`;
      });
      if (p >= 1) {
        elapsedRef.current = 0;
        setIndex((v) => (v + 1) % N);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [index, paused]);

  useEffect(() => {
    SLIDES.forEach((s) => {
      const img = new window.Image();
      img.src = s.src;
    });
  }, []);

  const description = typeof slide.description === "string"
    ? slide.description
    : slide.description[locale as "vi" | "en"] || slide.description.en;

  return (
    <section
      id="hero-section"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") goTo(index + 1);
        if (e.key === "ArrowLeft") goTo(index - 1);
      }}
      style={{ backgroundColor: slide.bg, transition: "background-color 700ms cubic-bezier(0.4,0,0.2,1)" }}
      className="relative w-full overflow-hidden"
      aria-roledescription="carousel"
    >
      {/* Ánh sáng + grain */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 top-1/3 size-[520px] rounded-full bg-white/[0.06] blur-3xl" />
        <div className="absolute right-[-10%] top-[10%] size-[640px] rounded-full bg-[#99d6b3]/[0.10] blur-3xl" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/30 to-transparent" />
        <div className="absolute inset-0 opacity-40" style={{ backgroundImage: GRAIN_SVG_URI, backgroundSize: "200px 200px" }} />
      </div>

      <div className="relative mx-auto grid max-w-[72rem] items-center gap-6 px-5 pb-12 pt-24 lg:min-h-[min(100svh,920px)] lg:grid-cols-[1fr_1.15fr] lg:gap-8 lg:px-8 lg:pb-16 lg:pt-24 xl:max-w-[84rem] 2xl:max-w-[96rem] 2xl:gap-16">
        {/* ── Sân khấu sản phẩm ── */}
        <div className="relative order-1 mx-auto w-full max-w-[320px] sm:max-w-[440px] lg:order-2 lg:max-w-[600px] xl:max-w-[680px] 2xl:max-w-[780px]">
          <div className="relative aspect-square">
            <div className="absolute inset-[6%] rounded-full bg-white/[0.07] ring-1 ring-white/10" />
            <div className="absolute inset-[18%] rounded-full bg-gradient-to-b from-white/[0.14] to-white/[0.02]" />
            <TextRing text={t("hero_ring_text")} spin={!reduceMotion} />

            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={slide.src}
                className="absolute inset-0 flex items-center justify-center"
                initial={{ opacity: 0, y: 40, scale: 0.9, rotate: -6 }}
                animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, y: -30, scale: 0.94, rotate: 6 }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              >
                <motion.div
                  className="relative h-[92%] w-[74%]"
                  animate={reduceMotion ? undefined : { y: [0, -10, 0] }}
                  transition={reduceMotion ? undefined : { duration: 5, ease: "easeInOut", repeat: Infinity }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- ảnh PNG tách nền, cần giữ nguyên tỉ lệ */}
                  <img
                    src={slide.src}
                    alt={slide.name}
                    className="size-full select-none object-contain drop-shadow-[0_40px_60px_rgba(0,0,0,0.5)]"
                    draggable={false}
                  />
                </motion.div>
              </motion.div>
            </AnimatePresence>

            {/* Nhãn nổi */}
            <AnimatePresence mode="wait">
              <motion.span
                key={slide.series}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ delay: 0.25 }}
                className="absolute left-0 top-[14%] rounded-full bg-white/12 px-3.5 py-1.5 text-xs font-semibold text-white ring-1 ring-white/20 backdrop-blur-md"
              >
                {slide.series}
              </motion.span>
            </AnimatePresence>
            {groupMax !== null ? (
              <Link
                href={ROUTES.GROUP_ORDERS}
                className="absolute bottom-[10%] right-0 flex items-center gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-[#1a3c34] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.5)] transition-transform hover:-translate-y-0.5"
              >
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#1a3c34] text-white"><Users className="size-4" /></span>
                <span className="leading-tight">
                  <span className="block text-[11px] text-foreground/55">{t("hero_group_chip_label")}</span>
                  <span className="block text-sm font-semibold">{t("hero_group_chip_value", { value: groupMax })}</span>
                </span>
              </Link>
            ) : (
              <span className="absolute bottom-[10%] right-0 flex items-center gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-sm font-semibold text-[#1a3c34] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.5)]">
                <Truck className="size-4" /> {t("hero_delivery_chip")}
              </span>
            )}
          </div>
        </div>

        {/* ── Nội dung ── */}
        <div className="relative order-2 text-center lg:order-1 lg:text-left">
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50"
          >
            {t("hero_eyebrow")}
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="mt-3 text-4xl font-bold leading-[1.05] tracking-[-0.03em] text-white sm:text-5xl lg:text-6xl 2xl:text-7xl"
          >
            {t("hero_title_1")}
            <br />
            <span className="text-[#99d6b3]">{t("hero_title_2")}</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="mx-auto mt-4 max-w-md text-base leading-relaxed text-white/65 lg:mx-0 2xl:max-w-lg 2xl:text-lg"
          >
            {t("hero_subtitle")}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.22 }}
            className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start"
          >
            <Link
              href={ROUTES.MENU}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold text-[#1a3c34] shadow-[0_8px_32px_-8px_rgba(0,0,0,0.35)] transition-opacity hover:opacity-90"
            >
              {t("hero_cta_menu")}
              <ArrowRight className="size-4" />
            </Link>
            {group?.isEnabled && (
              <Link
                href={ROUTES.GROUP_ORDERS}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-white/30 bg-white/5 px-6 text-[15px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/12"
              >
                <Users className="size-4" />
                {t("hero_cta_group")}
                {groupMax !== null && (
                  <span className="rounded-full bg-[#99d6b3] px-2 py-0.5 text-[11px] font-bold text-[#1a3c34]">-{groupMax}%</span>
                )}
              </Link>
            )}
          </motion.div>

          {/* Món nổi bật — đổi theo slide */}
          <div className="mx-auto mt-9 max-w-md text-left lg:mx-0 2xl:max-w-lg">
            <div className="rounded-3xl bg-black/20 p-5 ring-1 ring-white/10 backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">{t("hero_featured")}</span>
                <span className="text-xs font-semibold tabular-nums text-white/45">
                  {String(index + 1).padStart(2, "0")} / {String(N).padStart(2, "0")}
                </span>
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={slide.slug}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.3 }}
                >
                  <p className="mt-2 text-xl font-semibold tracking-[-0.2px] text-white">{slide.name}</p>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-white/60">{description}</p>
                  <Link
                    href={`${ROUTES.MENU}${slide.slug}`}
                    className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#99d6b3] hover:underline"
                  >
                    {t("hero_featured_cta")} <ArrowUpRight className="size-4" />
                  </Link>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Chọn slide + tiến trình tự chạy */}
            <div className="mt-4 grid gap-3" style={{ gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }} role="tablist">
              {SLIDES.map((s, i) => (
                <button
                  key={s.slug}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={s.name}
                  onClick={() => goTo(i)}
                  className="group text-left"
                >
                  <span className="relative block h-1 overflow-hidden rounded-full bg-white/20">
                    <span
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      className="absolute inset-0 origin-left rounded-full bg-white"
                      style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
                    />
                  </span>
                  <span
                    className={`mt-2 hidden truncate text-xs font-medium transition-colors sm:block ${i === index ? "text-white" : "text-white/45 group-hover:text-white/75"}`}
                  >
                    {s.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
