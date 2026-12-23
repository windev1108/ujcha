"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  AnimatePresence, animate, motion, useInView, useMotionValue, useMotionValueEvent,
  useReducedMotion, useScroll, useSpring, useTransform,
} from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Pause, Play, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { fetchGroupOrderConfig } from "@/services/group-order/api";
import { usePromotionsQuery } from "@/services/promotions/hooks";
import { useFreeUpgradesQuery } from "@/services/free-upgrade/hooks";
import Magnet from "@/components/react-bits/Magnet";
import ShinyText from "@/components/react-bits/ShinyText";

export interface FigurineSlide {
  src: string; bg: string; glow: string; name: string; series: string; slug: string;
  description: string | { vi: string; en: string };
}

const SLIDES: FigurineSlide[] = [
  {
    src: "/images/matcha.png", bg: "#2f4a1c", glow: "#9cc56a",
    name: "Matcha Latte", series: "Matcha", slug: "/matcha-latte",
    description: {
      vi: "Bột matcha Nhật Bản thượng hạng kết hợp sữa tươi thanh trùng. Thơm mịn nồng nàn, ngọt dịu khó quên.",
      en: "Premium Japanese matcha powder blended with creamy fresh milk. Aromatic, smooth, and unforgettable.",
    },
  },
  {
    src: "/images/matcha-oreo.png", bg: "#35251a", glow: "#c9a27a",
    name: "Matcha OREO", series: "Mix OREO", slug: "/matcha-oreo-kem-cheese",
    description: {
      vi: "Matcha Nhật hoà quyện sữa tươi, lớp kem phô mai béo mịn và bánh OREO giòn tan.",
      en: "Japanese matcha with fresh milk, smooth cheese cream and crunchy OREO cookies.",
    },
  },
  {
    src: "/images/suachua-vietquoc.png", bg: "#2c1b4f", glow: "#9b7ae0",
    name: "Sữa Chua Sấy Việt Quất", series: "Sữa chua Mix", slug: "/sua-chua-say-viet-quat-kem-cheese",
    description: {
      vi: "Sữa chua sấy giòn rụm hoà cùng vị chua thanh của việt quất tươi. Ngọt dịu, thơm nồng.",
      en: "Crispy dried yogurt with the fresh tartness of blueberries. Sweet and aromatic.",
    },
  },
];

const N = SLIDES.length;
const DURATION = 6;
const EASE = [0.22, 1, 0.36, 1] as const;

export default function HeroSection() {
  const t = useTranslations();
  const locale = useLocale() as "vi" | "en";
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: 0.1 });
  const [{ index, prev }, setSlide] = useState({ index: 0, prev: 0 });
  const [paused, setPaused] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const slide = SLIDES[index];
  const description = typeof slide.description === "string" ? slide.description : slide.description[locale] ?? slide.description.en;

  const { data: group } = useQuery({
    queryKey: ["group-order", "public-config"],
    queryFn: fetchGroupOrderConfig,
    staleTime: 5 * 60 * 1000,
  });
  const tiers = (group?.discountTiers ?? []).filter((x) => x.discountType === "percent");
  const groupMax = group?.isEnabled && tiers.length ? Math.max(...tiers.map((x) => x.discountValue)) : null;
  const { data: promotions } = usePromotionsQuery();
  const { data: upgrades = [] } = useFreeUpgradesQuery();
  const badge = upgrades[0]?.name ?? promotions?.campaign?.name ?? null;

  /* Autoplay: một motion value điều khiển thanh tiến trình, không re-render */
  const progress = useMotionValue(0);
  const goTo = useCallback((i: number) => {
    progress.set(0);
    setSlide((s) => {
      const next = (i + N) % N;
      return next === s.index ? s : { index: next, prev: s.index };
    });
  }, [progress]);

  useEffect(() => {
    if (!inView || paused || scrolled || reduce) return;
    const controls = animate(progress, 1, {
      duration: DURATION * (1 - progress.get()),
      ease: "linear",
      onComplete: () => goTo(index + 1),
    });
    return () => controls.stop();
  }, [index, inView, paused, scrolled, reduce, progress, goTo]);

  /* Chuyển động theo cuộn (Apple) */
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 28, restDelta: 0.001 });
  useMotionValueEvent(scrollYProgress, "change", (v) => setScrolled(v > 0.15));
  const cupScale = useTransform(p, [0, 0.6], [1, 1.08]);
  const wordX = useTransform(p, [0, 1], ["0vw", "-18vw"]);
  const frameScale = useTransform(p, [0.75, 1], [1, 0.92]);
  const frameRadius = useTransform(p, [0.75, 1], [0, 40]);

  /* Nghiêng 3D theo chuột (Framer) */
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-18, 18]), { stiffness: 150, damping: 18 });
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [10, -10]), { stiffness: 150, damping: 18 });
  const onMove = (e: PointerEvent) => {
    if (reduce || e.pointerType !== "mouse") return;
    mx.set(e.clientX / window.innerWidth - 0.5);
    my.set(e.clientY / window.innerHeight - 0.5);
  };

  return (
    <section
      id="hero-section"
      ref={ref}
      aria-roledescription="carousel"
      className={`relative w-full ${reduce ? "h-svh" : "h-[170svh]"}`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") goTo(index + 1);
        if (e.key === "ArrowLeft") goTo(index - 1);
      }}
    >
      <motion.div
        onPointerMove={onMove}
        style={{
          backgroundColor: SLIDES[prev].bg,
          scale: reduce ? 1 : frameScale,
          borderRadius: reduce ? 0 : frameRadius,
        }}
        className="sticky top-0 isolate h-svh min-h-[640px] overflow-hidden text-white"
      >
        {/* Màu mới loang tròn từ tâm ly */}
        <motion.div
          key={slide.slug}
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{ background: `radial-gradient(circle at 50% 62%, ${slide.glow}66, ${slide.bg} 60%)` }}
          initial={reduce ? false : { clipPath: "circle(0% at 50% 62%)" }}
          animate={{ clipPath: "circle(150% at 50% 62%)" }}
          transition={{ duration: 1.1, ease: [0.76, 0, 0.24, 1] }}
        />

        {/* Chữ khổng lồ phía sau ly, từng ký tự trồi lên */}
        <motion.div aria-hidden style={{ x: reduce ? 0 : wordX }} className="pointer-events-none absolute inset-x-0 top-[42%] flex justify-center">
          <AnimatePresence mode="wait">
            <motion.div key={slide.series} className="flex overflow-hidden whitespace-pre py-[0.1em] text-[14vw] font-black uppercase leading-[1.25] tracking-[-0.05em] text-white/10">
              {Array.from(slide.series.normalize("NFC")).map((c, i) => (
                <motion.span
                  key={i}
                  initial={reduce ? false : { y: "110%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "-110%", transition: { duration: 0.25, delay: i * 0.015 } }}
                  transition={{ duration: 0.7, delay: i * 0.035, ease: EASE }}
                >
                  {c}
                </motion.span>
              ))}
            </motion.div>
          </AnimatePresence>
        </motion.div>

        {/* Badge + tên món đang hiển thị */}
        <div
          className="absolute inset-x-0 2xl:top-36 top-20  z-20 flex flex-col items-center px-5 text-center"
        >
          {badge && (
            <button
              type="button"
              onClick={() => document.getElementById("perks")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" })}
              className="mb-4 inline-flex max-w-full items-center gap-2 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 text-[13px] font-semibold backdrop-blur-md hover:bg-white/20"
            >
              <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#1a3c34]">{t("home_upgrade_eyebrow")}</span>
              <ShinyText text={badge} speed={3} className="truncate" />
            </button>
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={slide.slug}
              initial={reduce ? false : { opacity: 0, y: 32, filter: "blur(10px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -16, filter: "blur(8px)", transition: { duration: 0.2 } }}
              transition={{ duration: 0.6, ease: EASE }}
              className="flex flex-col items-center"
            >
              <h1 className="max-w-4xl text-balance text-[2rem] font-bold leading-[1.15] tracking-[-0.03em] sm:text-5xl 2xl:text-6xl">
                {slide.name}
              </h1>
              <p className="mt-2 line-clamp-2 max-w-lg text-sm leading-relaxed text-white/75 sm:text-base">{description}</p>
              <Link href={`${ROUTES.MENU}${slide.slug}`} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                {t("hero_featured_cta")} <ArrowUpRight className="size-4" />
              </Link>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Sân khấu ly: vuốt/kéo để đổi món */}
        <motion.div
          onPanEnd={(_, info) => {
            if (Math.abs(info.offset.x) > 48 && Math.abs(info.offset.x) > Math.abs(info.offset.y) * 1.5)
              goTo(index + (info.offset.x < 0 ? 1 : -1));
          }}
          style={{ scale: reduce ? 1 : cupScale, transformOrigin: "50% 100%", perspective: 900, touchAction: "pan-y" }}
          className="absolute inset-x-0 bottom-[170px] z-10 mx-auto h-[40svh] w-[min(90vw,480px)]"
        >
          <motion.div style={{ rotateX, rotateY, transformStyle: "preserve-3d" }} className="relative size-full">
            {SLIDES.map((s, i) => (
              <motion.div
                key={s.src}
                className="absolute inset-0"
                initial={false}
                animate={
                  i === index
                    ? { opacity: 1, y: 0, rotate: 0, scale: 1, filter: "blur(0px)" }
                    : { opacity: 0, y: i === prev ? -90 : 120, rotate: i === prev ? -18 : 18, scale: 0.7, filter: "blur(12px)" }
                }
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 90, damping: 15 }}
              >
                <Image src={s.src} alt={i === index ? s.name : ""} aria-hidden={i !== index} fill priority draggable={false}
                  sizes="(min-width:640px) 480px, 90vw" className="select-none object-contain drop-shadow-[0_30px_30px_rgba(0,0,0,0.35)]" />
              </motion.div>
            ))}
          </motion.div>
        </motion.div>

        {/* CTA + dock chọn vị */}
        <div className="absolute inset-x-0 bottom-5 z-30 flex flex-col items-center gap-4 px-4">
          <div className="flex flex-wrap justify-center gap-3">
            <Magnet padding={60} magnetStrength={4}>
              <Link href={ROUTES.MENU} className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 font-semibold text-[#1a3c34]">
                {t("hero_cta_menu")} <ArrowRight className="size-4" />
              </Link>
            </Magnet>
            {group?.isEnabled && (
              <Link href={ROUTES.GROUP_ORDERS} className="inline-flex h-12 items-center gap-2 rounded-full border border-white/30 px-5 font-semibold backdrop-blur-md hover:bg-white/10">
                <Users className="size-4" /> {t("hero_cta_group")}
                {groupMax !== null && <span className="rounded-full bg-[#99d6b3] px-2 py-0.5 text-[11px] font-bold text-[#1a3c34]">-{groupMax}%</span>}
              </Link>
            )}
          </div>

          <div className="flex items-center gap-1 rounded-full bg-black/25 p-1.5 backdrop-blur-xl">
            {SLIDES.map((s, i) => (
              <button key={s.slug} type="button" onClick={() => goTo(i)} aria-label={s.name} aria-current={i === index}
                className="relative rounded-full px-3 py-2 text-xs font-semibold sm:px-4">
                {i === index && (
                  <motion.span layoutId="hero-pill" className="absolute inset-0 overflow-hidden rounded-full bg-white/15"
                    transition={{ type: "spring", stiffness: 350, damping: 30 }}>
                    <motion.span style={{ scaleX: progress }} className="absolute inset-0 origin-left bg-white/20" />
                  </motion.span>
                )}
                <span className="relative">{s.series}</span>
              </button>
            ))}
            {!reduce && (
              <button type="button" onClick={() => setPaused((v) => !v)}
                aria-label={paused ? (locale === "en" ? "Play" : "Phát") : locale === "en" ? "Pause" : "Tạm dừng"}
                className="flex size-8 items-center justify-center rounded-full hover:bg-white/15">
                {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </section>
  );
}