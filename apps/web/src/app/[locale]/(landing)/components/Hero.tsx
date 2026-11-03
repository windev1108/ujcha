"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Truck, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { fetchGroupOrderConfig } from "@/services/group-order/api";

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
  "bg-white/[0.08] backdrop-blur-2xl ring-1 ring-inset ring-white/15 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28),0_30px_80px_-30px_rgba(0,0,0,0.55)]";

export default function HeroSection() {
  const t = useTranslations();
  const locale = useLocale();
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const elapsedRef = useRef(0);
  const slide = SLIDES[index];

  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 80, damping: 18 });
  const sy = useSpring(py, { stiffness: 80, damping: 18 });
  const productX = useTransform(sx, (v) => v * 18);
  const productY = useTransform(sy, (v) => v * 14);
  const cardRotY = useTransform(sx, (v) => v * 6);
  const cardRotX = useTransform(sy, (v) => v * -5);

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

  // Thanh tiến trình cập nhật trực tiếp qua ref để không render lại mỗi khung hình.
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
      onMouseLeave={() => {
        setPaused(false);
        px.set(0);
        py.set(0);
      }}
      onMouseMove={(e) => {
        if (reduceMotion) return;
        const r = e.currentTarget.getBoundingClientRect();
        px.set(((e.clientX - r.left) / r.width - 0.5) * 2);
        py.set(((e.clientY - r.top) / r.height - 0.5) * 2);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") goTo(index + 1);
        if (e.key === "ArrowLeft") goTo(index - 1);
      }}
      style={{ backgroundColor: slide.bg, transition: "background-color 800ms cubic-bezier(0.4,0,0.2,1)" }}
      className="relative w-full overflow-hidden"
      aria-roledescription="carousel"
    >
      {/* Nền: mảng màu mờ đổi theo slide để lớp kính phía trên có thứ để "bắt" */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <motion.div
          className="absolute -right-[10%] top-[-10%] size-[44rem] rounded-full blur-[120px]"
          animate={{ backgroundColor: slide.glow, opacity: 0.45 }}
          transition={{ duration: 0.9 }}
        />
        <motion.div
          className="absolute -left-[15%] bottom-[-25%] size-[36rem] rounded-full blur-[120px]"
          animate={{ backgroundColor: slide.glow, opacity: 0.22 }}
          transition={{ duration: 0.9 }}
        />
        <div className="absolute left-[30%] top-[40%] size-[22rem] rounded-full bg-[#99d6b3]/15 blur-[100px]" />
        <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/35 to-transparent" />
        <div className="absolute inset-0 opacity-40 mix-blend-overlay" style={{ backgroundImage: GRAIN_SVG_URI, backgroundSize: "200px 200px" }} />
      </div>

      {/* Chữ chìm khổng lồ */}
      <AnimatePresence mode="wait">
        <motion.p
          key={slide.series}
          aria-hidden
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -30 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="pointer-events-none absolute inset-x-0 bottom-[-0.12em] select-none whitespace-nowrap text-center text-[22vw] font-bold uppercase leading-none tracking-[-0.06em] text-white/[0.05] lg:text-[16vw]"
        >
          {slide.series}
        </motion.p>
      </AnimatePresence>

      <div className="relative mx-auto grid max-w-[72rem] items-center gap-10 px-5 pb-12 pt-24 lg:min-h-[min(100svh,940px)] lg:grid-cols-[1fr_1fr] lg:gap-12 lg:px-8 lg:pb-16 xl:max-w-[84rem] 2xl:max-w-[96rem]">
        {/* ── Sân khấu: thẻ kính, ly nước nhô ra khỏi mép trên ── */}
        <div className="relative order-1 mx-auto w-full max-w-[340px] [perspective:1200px] sm:max-w-[420px] lg:order-2 lg:max-w-[500px] 2xl:max-w-[580px]">
          <motion.div
            className="relative aspect-[4/5]"
            style={reduceMotion ? undefined : { rotateX: cardRotX, rotateY: cardRotY, transformStyle: "preserve-3d" }}
          >
            <div className={`absolute inset-x-0 bottom-0 top-[24%] overflow-hidden rounded-[2rem] ${GLASS}`}>
              <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-white/20 via-white/[0.04] to-transparent" />
              <div aria-hidden className="absolute -top-1/2 left-1/2 size-[120%] -translate-x-1/2 rounded-full bg-white/10 blur-3xl" />

              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">{t("hero_featured")}</span>
                  <span className="text-xs font-semibold tabular-nums text-white/55">
                    {String(index + 1).padStart(2, "0")} / {String(N).padStart(2, "0")}
                  </span>
                </div>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={slide.slug}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.35, ease: EASE }}
                  >
                    <p className="mt-2 text-xl font-semibold tracking-[-0.2px] text-white sm:text-2xl">{slide.name}</p>
                    <p className="mt-1 hidden text-sm leading-relaxed text-white/65 line-clamp-2 sm:block">{description}</p>
                    <Link
                      href={`${ROUTES.MENU}${slide.slug}`}
                      className="mt-3 inline-flex h-9 items-center gap-1 rounded-full bg-white/12 px-4 text-[13px] font-semibold text-white ring-1 ring-inset ring-white/20 backdrop-blur-md transition-colors hover:bg-white/20"
                    >
                      {t("hero_featured_cta")} <ArrowUpRight className="size-4" />
                    </Link>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Quầng màu từ chính ảnh sản phẩm, nằm sau ly */}
            <AnimatePresence initial={false}>
              <motion.div
                key={`glow-${slide.src}`}
                aria-hidden
                className="pointer-events-none absolute inset-x-[15%] top-[6%] h-[55%]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.6 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.8 }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={slide.src} alt="" className="size-full scale-110 object-contain blur-3xl saturate-150" />
              </motion.div>
            </AnimatePresence>

            <motion.div
              className="absolute inset-x-[10%] top-[-4%] bottom-[34%]"
              style={reduceMotion ? undefined : { x: productX, y: productY, translateZ: 60 }}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={slide.src}
                  className="absolute inset-0"
                  initial={{ opacity: 0, y: 60, scale: 0.86, rotate: -8 }}
                  animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, y: -40, scale: 0.92, rotate: 8 }}
                  transition={{ duration: 0.7, ease: EASE }}
                >
                  <motion.div
                    className="size-full"
                    animate={reduceMotion ? undefined : { y: [0, -10, 0] }}
                    transition={reduceMotion ? undefined : { duration: 5, ease: "easeInOut", repeat: Infinity }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- ảnh PNG tách nền, cần giữ nguyên tỉ lệ */}
                    <img
                      src={slide.src}
                      alt={slide.name}
                      className="size-full select-none object-contain drop-shadow-[0_40px_50px_rgba(0,0,0,0.5)]"
                      draggable={false}
                    />
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            </motion.div>

            {/* Nhãn kính nổi */}
            <AnimatePresence mode="wait">
              <motion.span
                key={slide.series}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ delay: 0.25, ease: EASE }}
                className={`absolute -left-3 top-[30%] rounded-full px-3.5 py-1.5 text-xs font-semibold text-white sm:-left-6 ${GLASS}`}
              >
                {slide.series}
              </motion.span>
            </AnimatePresence>
            {groupMax !== null ? (
              <Link
                href={ROUTES.GROUP_ORDERS}
                className={`absolute -right-3 top-[44%] flex items-center gap-2.5 rounded-2xl py-2 pl-2 pr-3.5 text-white transition-transform hover:-translate-y-0.5 sm:-right-8 ${GLASS}`}
              >
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#99d6b3] text-[#1a3c34]"><Users className="size-4" /></span>
                <span className="leading-tight">
                  <span className="block text-[11px] text-white/60">{t("hero_group_chip_label")}</span>
                  <span className="block text-sm font-semibold">{t("hero_group_chip_value", { value: groupMax })}</span>
                </span>
              </Link>
            ) : (
              <span className={`absolute -right-3 top-[44%] flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-white sm:-right-8 ${GLASS}`}>
                <Truck className="size-4 text-[#99d6b3]" /> {t("hero_delivery_chip")}
              </span>
            )}
          </motion.div>
        </div>

        {/* ── Nội dung ── */}
        <div className="relative order-2 text-center lg:order-1 lg:text-left">
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ease: EASE }}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/75 ${GLASS}`}
          >
            <span className="relative flex size-1.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-[#99d6b3] opacity-75" />
              <span className="relative size-1.5 rounded-full bg-[#99d6b3]" />
            </span>
            {t("hero_eyebrow")}
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.6, ease: EASE }}
            className="mt-5 text-[2.6rem] font-bold leading-[1.02] tracking-[-0.035em] text-white sm:text-6xl lg:text-[4.25rem] 2xl:text-[5rem]"
          >
            {t("hero_title_1")}
            <br />
            <span className="bg-gradient-to-r from-[#c8f0d8] via-[#99d6b3] to-white/80 bg-clip-text text-transparent">
              {t("hero_title_2")}
            </span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.16, ease: EASE }}
            className="mx-auto mt-5 max-w-md text-base leading-relaxed text-white/70 lg:mx-0 2xl:max-w-lg 2xl:text-lg"
          >
            {t("hero_subtitle")}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.24, ease: EASE }}
            className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start"
          >
            <Link
              href={ROUTES.MENU}
              className="group inline-flex h-12 items-center gap-2 rounded-full bg-white pl-7 pr-2 text-[15px] font-semibold text-[#1a3c34] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.45)] transition-opacity hover:opacity-90"
            >
              {t("hero_cta_menu")}
              <span className="flex size-8 items-center justify-center rounded-full bg-[#1a3c34] text-white transition-transform group-hover:translate-x-0.5">
                <ArrowRight className="size-4" />
              </span>
            </Link>
            {group?.isEnabled && (
              <Link
                href={ROUTES.GROUP_ORDERS}
                className={`inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-semibold text-white transition-colors hover:bg-white/15 ${GLASS}`}
              >
                <Users className="size-4" />
                {t("hero_cta_group")}
                {groupMax !== null && (
                  <span className="rounded-full bg-[#99d6b3] px-2 py-0.5 text-[11px] font-bold text-[#1a3c34]">-{groupMax}%</span>
                )}
              </Link>
            )}
          </motion.div>

          {/* Dock kính chọn món + tiến trình tự chạy */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32, ease: EASE }}
            role="tablist"
            className={`mx-auto mt-10 grid max-w-md gap-1.5 rounded-[1.75rem] p-1.5 lg:mx-0 2xl:max-w-lg ${GLASS}`}
            style={{ gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }}
          >
            {SLIDES.map((s, i) => {
              const active = i === index;
              return (
                <button
                  key={s.slug}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={s.name}
                  onClick={() => goTo(i)}
                  className={`relative flex items-center justify-center gap-2 overflow-hidden rounded-[1.25rem] p-2 text-left transition-colors sm:justify-start ${active ? "bg-white/15" : "hover:bg-white/8"}`}
                >
                  <span className="relative size-10 shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.src} alt="" className={`size-full object-contain transition-transform duration-500 ${active ? "scale-110" : "scale-95 opacity-70"}`} />
                  </span>
                  <span className={`hidden min-w-0 truncate text-xs font-semibold sm:block ${active ? "text-white" : "text-white/55"}`}>
                    {s.name}
                  </span>
                  <span className="absolute inset-x-3 bottom-1 h-0.5 overflow-hidden rounded-full bg-white/10">
                    <span
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      className="absolute inset-0 origin-left rounded-full bg-white/80"
                      style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
                    />
                  </span>
                </button>
              );
            })}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
