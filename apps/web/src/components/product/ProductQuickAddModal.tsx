"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { X, ShoppingCart, Check, Loader2, Minus, Plus, ArrowRight, StickyNote, Gift, ChevronsUp, AlertCircle, Info } from "lucide-react";
import { useAddToCartMutation, useUpdateCartItemMutation } from "@/services/cart/hooks";
import { useAuthStore } from "@/store/auth-store";
import { useCartStore } from "@/store/cart-store";
import {
  normalizeOptionGroups,
  computeOptionSurcharge,
  formatVnd,
} from "@/lib/product-options";
import type { ApiCartItem } from "@/services/cart/types";
import { useTranslations, useLocale } from "next-intl";
import { getDisplayName, getValueLabel, getDisplayDescription } from "@/lib/product-name";
import { useOutOfStockToppingNames } from "@/services/topping/hooks";
import { toppingNameKey } from "@/services/topping/api";
import { FreeUpgradePromo } from "@/services/free-upgrade/api";
import { Cup, cupFree, isSizeGroup, lineFree, PromoChannel, promosForChannel, sizeDeltaOfSelection, sizeEligible, toppingEligible, upsizeBlocksTopping } from "@/lib/free-upgrade";
import { useFreeUpgradesQuery } from "@/services/free-upgrade/hooks";
import { useCartUsedCups } from "@/hooks/useCartUsedCups";


const PLACEHOLDER_BG = [
  "#1a3c34", "#2d1a0a", "#0d2035", "#1a0d2e",
  "#1a2e0d", "#2e1a0d", "#0d2e2e", "#2e2a0d",
] as const;

// Accepts both ApiProduct and ApiCartProduct shapes
type ModalProduct = {
  id: string;
  name: string;
  nameTranslation?: Record<string, string> | null;
  slug: string;
  price: string;
  imageUrls: string[];
  discountPercent: number;
  finalPrice?: number;
  optionGroups: unknown;
  toppings?: { id: string; name: string; price: number; nameTranslation?: Record<string, string> | null; imageUrl?: string; isActive?: boolean }[];
  category: { name: string; nameTranslation?: Record<string, string> | null };
  description?: string | null;
  descriptionTranslation?: Record<string, string> | null;
  isSoldOut?: boolean;
};

export type GroupOrderDraftValue = {
  quantity: number;
  freePick?: "upsize" | "topping";
  selectedOptions: Record<string, string>;
  toppings: Array<{ toppingId: string; name: string; price: number; nameTranslation?: Record<string, string> }>;
  note?: string;
};

type Props = {
  product?: ModalProduct | null;
  productIndex?: number;
  open: boolean;
  onClose: () => void;
  editItem?: ApiCartItem | null;
  /** Chế độ tự xử lý món (đơn nhóm, gọi tại bàn): modal không đụng tới giỏ hàng. */
  onGroupConfirm?: (value: GroupOrderDraftValue, meta: { unitPrice: number }) => void;
  groupInitial?: GroupOrderDraftValue;
  confirmLabel?: string;
  notePlaceholder?: string;
  promoChannel?: PromoChannel
  usedCups?: number;
};

export function ProductQuickAddModal({
  product,
  productIndex = 0,
  open,
  onClose,
  editItem,
  onGroupConfirm,
  groupInitial,
  confirmLabel,
  notePlaceholder,
  promoChannel,
  usedCups: usedCupsProp,
}: Props) {
  const isGroupOrderMode = !!onGroupConfirm;
  const isEditMode = !!editItem;
  const t = useTranslations();
  const locale = useLocale();
  const accessToken = useAuthStore((s) => s.accessToken);

  const resolvedProduct: ModalProduct | null = product ?? editItem?.product ?? null;
  const cartUsed = useCartUsedCups(open && !isGroupOrderMode && usedCupsProp === undefined, editItem?.id);
  const usedCups = usedCupsProp ?? cartUsed;

  const { data: oosNameKeys = [] } = useOutOfStockToppingNames();
  const oosSet = useMemo(() => new Set(oosNameKeys), [oosNameKeys]);
  const toppings = (resolvedProduct?.toppings ?? [])
    .filter((top) => top.isActive !== false)
    .filter((top) => !oosSet.has(toppingNameKey(top.name)));

  useEffect(() => {
    setSelectedToppings((prev) => {
      const allowedIds = new Set(toppings.map((t) => t.id));
      const next = new Set([...prev].filter((id) => allowedIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [oosSet]); // eslint-disable-line react-hooks/exhaustive-deps

  const optionGroups = useMemo(
    () => (resolvedProduct ? normalizeOptionGroups(resolvedProduct.optionGroups) : []),
    [resolvedProduct],
  );

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [selectedToppings, setSelectedToppings] = useState<Set<string>>(new Set());
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [freePick, setFreePick] = useState<"upsize" | "topping" | null>(null);

  useEffect(() => {
    if (!open || !resolvedProduct) return;
    setActiveImageIdx(0);
    setAddedFeedback(false);
    setFreePick(isEditMode && editItem ? (editItem.freePick ?? null) : groupInitial?.freePick ?? null);
    if (isEditMode && editItem) {
      setQuantity(editItem.quantity);
      setSelectedToppings(new Set((editItem.toppings ?? []).map((top) => top.toppingId)));
      const opts: Record<string, string> = {};
      for (const grp of optionGroups) {
        opts[grp.name] =
          editItem.selectedOptions[grp.name] ??
          editItem.selectedOptions[grp.id] ??
          grp.values[0]?.label ??
          "";
      }
      setSelectedOptions(opts);
      setNote(editItem.note ?? "");
    } else if (groupInitial) {
      setQuantity(groupInitial.quantity ?? 1);
      setSelectedToppings(new Set(groupInitial.toppings?.map((t) => t.toppingId) ?? []));
      const opts: Record<string, string> = {};
      for (const grp of optionGroups) {
        opts[grp.name] = groupInitial.selectedOptions?.[grp.name] ?? grp.values[0]?.label ?? "";
      }
      setSelectedOptions(opts);
      setNote(groupInitial.note ?? "");
    } else {
      const init: Record<string, string> = {};
      for (const g of optionGroups) {
        if (g.values[0]) init[g.name] = g.values[0].label;
      }
      setSelectedOptions(init);
      setSelectedToppings(new Set());
      setQuantity(1);
      setNote("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  const { mutate: addToCart, isPending: isAdding } = useAddToCartMutation();
  const { mutate: updateItem, isPending: isUpdating } = useUpdateCartItemMutation();
  const addLocalItem = useCartStore((s) => s.addItem);
  const updateLocalItem = useCartStore((s) => s.updateItem);

  const isPending = isAdding || isUpdating;

  const basePrice = resolvedProduct ? parseFloat(resolvedProduct.price) : 0;
  const hasDiscount = (resolvedProduct?.discountPercent ?? 0) > 0;
  const discountedBase = resolvedProduct?.finalPrice ?? basePrice;

  const optionSurcharge = useMemo(
    () => computeOptionSurcharge(optionGroups, selectedOptions),
    [optionGroups, selectedOptions],
  );

  const toppingTotal = useMemo(
    () => toppings.filter((top) => selectedToppings.has(top.id)).reduce((s, top) => s + top.price, 0),
    [toppings, selectedToppings],
  );
  const unitPrice = discountedBase + optionSurcharge + toppingTotal;
  const { data: allPromos = [] } = useFreeUpgradesQuery();
  const promos = useMemo(() => promosForChannel(allPromos, promoChannel), [allPromos, promoChannel]);
  const hasSizeCharge = optionGroups.some(
    (g) => isSizeGroup(g.name, g.values.map((v) => v.label)) && g.values.some((v) => v.priceDelta > 0),
  );
  // Chỉ hiện khi chiến dịch thực sự áp được cho món này.
  const activePromos = promos.some(
    (p) => (p.freeUpsize && hasSizeCharge) || (p.freeTopping && toppings.length > 0),
  )
    ? promos
    : [];
  const remainingOf = (p: FreeUpgradePromo) => Math.max(0, p.maxCupsPerOrder - usedCups);
  const limitReached = activePromos.length > 0 && activePromos.every((p) => remainingOf(p) <= 0);
  // Promo dùng để TÍNH GIÁ: bỏ promo đã hết ly, và giới hạn số ly còn lại
  const pricingPromos = activePromos
    .filter((p) => remainingOf(p) > 0)
    .map((p) => ({ ...p, maxCupsPerOrder: remainingOf(p) }));

  const selSizeDelta = sizeDeltaOfSelection(optionGroups, selectedOptions);
  const cupBase = discountedBase + optionSurcharge - selSizeDelta;
  const exclusive = !pricingPromos.some((p) => p.allowBoth);

  // Ứng viên free, tính độc lập với nhau
  const freeTopId =
    Array.from(selectedToppings).find((id) => {
      const top = toppings.find((x) => x.id === id);
      return !!top && toppingEligible(pricingPromos, cupBase, top.price, 0);
    }) ?? null;
  const sizeCand = selSizeDelta > 0 && sizeEligible(pricingPromos, cupBase, selSizeDelta);

  const owner: "upsize" | "topping" | null = !exclusive
    ? null
    : freeTopId && sizeCand
      ? freePick === "upsize" ? "upsize" : "topping"
      : freeTopId ? "topping"
        : sizeCand ? "upsize"
          : null;

  const cupOf = (opts: Record<string, string>, topIds: Set<string>): Cup => {
    const tp = Array.from(topIds)
      .map((id) => toppings.find((x) => x.id === id)?.price)
      .filter((x): x is number => x !== undefined);
    return {
      unitPrice: discountedBase + computeOptionSurcharge(optionGroups, opts) + tp.reduce((s, x) => s + x, 0),
      sizeDelta: sizeDeltaOfSelection(optionGroups, opts),
      toppingPrices: tp,
      prefer: owner ?? undefined,
    };
  };

  const sizeDeltaFor = (v: { priceDelta: number }) =>
    owner !== "topping" && sizeEligible(pricingPromos, cupBase, v.priceDelta) ? 0 : v.priceDelta;

  const toppingPriceFor = (top: { id: string; price: number }) => {
    if (owner === "upsize") return top.price;
    const isFree = selectedToppings.has(top.id)
      ? top.id === freeTopId
      : freeTopId === null && toppingEligible(pricingPromos, cupBase, top.price, 0);
    return isFree ? 0 : top.price;
  };
  const free = cupFree(pricingPromos, cupOf(selectedOptions, selectedToppings));
  const unitFree = free.upsize + free.topping;
  const unitPayable = unitPrice - unitFree;
  const lineSaved = lineFree(pricingPromos, cupOf(selectedOptions, selectedToppings), quantity);
  const totalPrice = unitPrice * quantity - lineSaved;

  function toggleTopping(id: string, isCurrentlyActive: boolean) {
    if (!isCurrentlyActive && exclusive) setFreePick(owner === "upsize" ? "upsize" : "topping");
    setSelectedToppings((prev) => {
      const next = new Set(prev);
      if (isCurrentlyActive) next.delete(id);
      else {
        if (next.size >= 3) next.delete(next.values().next().value!);
        next.add(id);
      }
      return next;
    });
  }

  function handleSubmit() {
    if (!resolvedProduct) return;

    if (isGroupOrderMode && onGroupConfirm) {
      onGroupConfirm({
        quantity,
        freePick: owner ?? undefined,
        selectedOptions,
        toppings: toppings
          .filter((top) => selectedToppings.has(top.id))
          .map((top) => ({ toppingId: top.id, name: top.name, price: top.price, nameTranslation: top.nameTranslation ?? undefined })),
        note: note.trim() || undefined,
      }, { unitPrice });
      onClose();
      return;
    }

    if (isEditMode && editItem) {
      const toppingSnapshots = toppings
        .filter((top) => selectedToppings.has(top.id))
        .map((top) => ({
          toppingId: top.id,
          topping: { id: top.id, name: top.name, price: String(top.price), nameTranslation: top.nameTranslation ?? {} },
        }));
      const toppingIds = Array.from(selectedToppings);

      if (!accessToken) {
        updateLocalItem({
          itemId: editItem.id,
          quantity,
          selectedOptions,
          toppingSnapshots,
          note,
        });
        onClose();
        return;
      }

      updateItem(
        {
          itemId: editItem.id,
          quantity,
          selectedOptions,
          toppingIds,
          toppingSnapshots,
          note: note || undefined,
        },
        { onSuccess: onClose },
      );
      return;
    }

    const productSnapshot = {
      id: resolvedProduct.id,
      name: resolvedProduct.name,
      nameTranslation: resolvedProduct.nameTranslation ?? undefined,
      slug: resolvedProduct.slug,
      price: resolvedProduct.price,
      finalPrice: resolvedProduct.finalPrice!,
      imageUrls: resolvedProduct.imageUrls,
      discountPercent: resolvedProduct.discountPercent,
      optionGroups: resolvedProduct.optionGroups as any,
      category: {
        name: resolvedProduct.category.name,
        nameTranslation: resolvedProduct.category.nameTranslation ?? undefined,
      },
    };
    const toppingSnapshots = toppings
      .filter((top) => selectedToppings.has(top.id))
      .map((top) => ({
        toppingId: top.id,
        topping: { id: top.id, name: top.name, price: String(top.price), nameTranslation: top.nameTranslation ?? {} },
      }));
    const toppingIds = Array.from(selectedToppings);

    if (!accessToken) {
      addLocalItem({ productId: resolvedProduct.id, quantity, selectedOptions, toppingIds, product: productSnapshot, toppingSnapshots, note });
      setAddedFeedback(true);
      setTimeout(() => { setAddedFeedback(false); onClose(); }, 300);
      return;
    }

    addToCart(
      { productId: resolvedProduct.id, quantity, selectedOptions, toppingIds, product: productSnapshot, toppingSnapshots, note: note || undefined },
      {
        onSuccess: () => {
          setAddedFeedback(true);
          setTimeout(() => { setAddedFeedback(false); onClose(); }, 300);
        },
      },
    );
  }

  const displayName = resolvedProduct ? getDisplayName(resolvedProduct, locale) : "";
  const bgColor = PLACEHOLDER_BG[productIndex % PLACEHOLDER_BG.length];
  const images = resolvedProduct?.imageUrls ?? [];
  const activeImage = images[activeImageIdx] ?? null;
  const isSoldOut = resolvedProduct?.isSoldOut ?? false;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && resolvedProduct && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="fixed inset-0 z-[9998] bg-black/45 backdrop-blur-[3px]"
            onClick={onClose}
          />

          {/* Modal */}
          <motion.div
            key="modal"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ type: "spring", stiffness: 340, damping: 32 }}
            className="fixed inset-x-0 bottom-0 z-[9999] mx-auto flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-white shadow-[0_-8px_60px_-8px_rgba(0,0,0,0.22)] md:inset-0 md:m-auto md:h-fit md:max-h-[88vh] md:max-w-[520px] md:rounded-[28px]"
          >
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">

                <button
                  onClick={onClose}
                  className="absolute right-4 top-4 z-10 flex size-8 items-center justify-center rounded-full bg-surface-card text-foreground transition-colors hover:bg-black/10"
                  aria-label={t("close")}
                >
                  <X className="size-4" />
                </button>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-5 sm:px-6">

                  {/* Ảnh cố định cỡ nhỏ: ảnh nguồn của món thường nhỏ, kéo theo chiều cao modal sẽ bị nhòe. */}
                  <div className="flex items-start gap-4 pr-10">
                    <button
                      type="button"
                      disabled={images.length < 2}
                      onClick={() => setActiveImageIdx((i) => (i + 1) % images.length)}
                      aria-label={displayName}
                      className="relative size-20 shrink-0 overflow-hidden rounded-2xl ring-1 ring-black/6 disabled:cursor-default sm:size-24"
                      style={{ backgroundColor: activeImage ? undefined : bgColor }}
                    >
                      {activeImage ? (
                        <Image src={activeImage} alt={displayName} fill className="object-cover" sizes="96px" quality={90} priority />
                      ) : (
                        <span className="absolute inset-0 flex select-none items-center justify-center text-3xl font-black text-white/25">
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      {hasDiscount && !isSoldOut && (
                        <span className="absolute left-1.5 top-1.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          -{resolvedProduct.discountPercent}%
                        </span>
                      )}
                      {isSoldOut && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-[11px] font-semibold text-white">
                          {t("sold_out")}
                        </span>
                      )}
                      {images.length > 1 && (
                        <span className="absolute bottom-1.5 left-0 right-0 flex justify-center gap-1">
                          {images.map((_, i) => (
                            <span key={i} className={`h-1 rounded-full transition-all ${i === activeImageIdx ? "w-3 bg-white" : "w-1 bg-white/60"}`} />
                          ))}
                        </span>
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">
                        {getDisplayName(resolvedProduct.category, locale)}
                      </p>
                      <h2 className="text-base font-semibold leading-snug text-foreground sm:text-xl">
                        {displayName}
                      </h2>
                      {(isEditMode || (isGroupOrderMode && groupInitial)) && (
                        <p className="text-xs font-medium text-muted">{t("edit")}</p>
                      )}
                      <div className="flex items-baseline gap-2.5">
                        <AnimatePresence mode="wait">
                          <motion.p
                            key={unitPayable}
                            initial={{ opacity: 0, y: -6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 6 }}
                            transition={{ duration: 0.16 }}
                            className="text-lg font-black tabular-nums text-kun-products-forest sm:text-xl"
                          >
                            {formatVnd(unitPayable)}
                          </motion.p>
                        </AnimatePresence>
                        {(unitFree > 0 || hasDiscount) && (
                          <p className="text-xs text-muted line-through sm:text-sm">
                            {formatVnd(unitFree > 0 ? unitPrice : basePrice)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {getDisplayDescription(resolvedProduct, locale) && (
                    <p className="mt-3 text-[13px] leading-relaxed text-foreground/60 line-clamp-2">
                      {getDisplayDescription(resolvedProduct, locale)}
                    </p>
                  )}

                  <div className="my-4 h-px bg-black/[0.06]" />
                  {activePromos.map((p, pi) => {
                    const overPrice = p.maxDrinkPrice > 0 && cupBase > p.maxDrinkPrice;
                    const blocked = !overPrice && owner === "upsize" && toppings.length > 0;
                    const rules = [
                      p.maxDrinkPrice > 0 && t("home_upgrade_cond_price", { amount: formatVnd(p.maxDrinkPrice) }),
                      t("home_upgrade_cond_cups", { count: p.maxCupsPerOrder }),
                      !promoChannel &&
                      p.channels.length > 0 &&
                      t("home_upgrade_channels", {
                        list: p.channels.map((c) => t(`home_upgrade_channel_${c}` as "home_upgrade_channel_delivery")).join(" · "),
                      }),
                    ].filter(Boolean) as string[];
                    const chips = [
                      p.freeUpsize && { key: "upsize", icon: <ChevronsUp className="size-3.5" />, label: t("home_upgrade_benefit_upsize"), cap: p.maxUpsizeValue, on: free.upsize > 0 },
                      p.freeTopping && { key: "topping", icon: <Plus className="size-3.5" />, label: t("home_upgrade_benefit_topping"), cap: p.maxToppingValue, on: free.topping > 0 },
                    ].filter(Boolean) as Array<{ key: string; icon: React.ReactNode; label: string; cap: number; on: boolean }>;

                    type Line = { tone: "ok" | "warn" | "idle"; Icon: typeof Check; text: string };
                    const lines: Line[] = overPrice
                      ? [{ tone: "warn", Icon: AlertCircle, text: t("quickadd_promo_over_price", { amount: formatVnd(p.maxDrinkPrice) }) }]
                      : limitReached
                        ? [{ tone: "warn", Icon: AlertCircle, text: t("quickadd_promo_limit_reached", { count: p.maxCupsPerOrder }) }]
                        : [
                          lineSaved > 0
                            ? {
                              tone: "ok",
                              Icon: Check,
                              text:
                                quantity > remainingOf(p)
                                  ? t("quickadd_promo_status_applied_partial", { count: remainingOf(p), total: quantity, amount: formatVnd(lineSaved) })
                                  : t("quickadd_promo_status_applied", { amount: formatVnd(lineSaved) }),
                            }
                            : {
                              tone: "idle",
                              Icon: Info,
                              text:
                                p.freeUpsize && hasSizeCharge && selSizeDelta === 0
                                  ? t("quickadd_promo_hint_upsize")
                                  : p.freeTopping && toppings.length > 0 && selectedToppings.size === 0
                                    ? t("quickadd_promo_hint_topping")
                                    : t("quickadd_promo_status_idle"),
                            },
                          ...(remainingOf(p) < p.maxCupsPerOrder
                            ? [{ tone: "idle" as const, Icon: Info, text: t("quickadd_promo_cups_left", { left: remainingOf(p), max: p.maxCupsPerOrder }) }]
                            : []),
                          ...(blocked ? [{ tone: "idle" as const, Icon: Info, text: t("quickadd_promo_status_one_used") }] : []),
                        ];
                    const toneCls = { ok: "text-emerald-700", warn: "text-amber-700", idle: "text-foreground/50" };

                    return (
                      <div
                        key={p.id}
                        className="mb-4 overflow-hidden rounded-2xl bg-gradient-to-br from-[#fff9ec] via-white to-[#f0faf6] ring-1 ring-amber-200/70"
                      >
                        <div className="flex items-center gap-2.5 px-3.5 pt-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#1a3c34] text-white">
                            <Gift className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-[#1a3c34]">{p.name}</p>
                            {rules.length > 0 && <p className="text-[11px] leading-snug text-foreground/55">{rules.join(" · ")}</p>}
                          </div>
                          {p.endsAt && (
                            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                              {t("home_upgrade_until", { date: new Date(p.endsAt).toLocaleDateString("vi-VN") })}
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 px-3.5">
                          {chips.map((c, i) => (
                            <Fragment key={c.key}>
                              {i > 0 && !p.allowBoth && (
                                <span className="text-[11px] font-medium text-foreground/45">{t("quickadd_promo_or")}</span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 transition-colors ${c.on ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-[#1a3c34] ring-[#1a3c34]/15"
                                  }`}
                              >
                                {c.on ? <Check className="size-3.5" /> : c.icon}
                                {c.label}
                                {c.cap > 0 && (
                                  <span className={`font-medium ${c.on ? "text-white/75" : "text-foreground/45"}`}>≤ {formatVnd(c.cap)}</span>
                                )}
                              </span>
                            </Fragment>
                          ))}
                        </div>
                        {pi === 0 && exclusive && freeTopId && sizeCand && !overPrice && !limitReached && (
                          <div className="mt-2.5 px-3.5">
                            <p className="mb-1.5 text-[11px] font-medium text-foreground/55">{t("quickadd_promo_pick_one")}</p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(["upsize", "topping"] as const).map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  aria-pressed={owner === k}
                                  onClick={() => setFreePick(k)}
                                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-semibold ring-1 transition-colors ${owner === k
                                    ? "bg-[#1a3c34] text-white ring-[#1a3c34]"
                                    : "bg-white text-[#1a3c34] ring-[#1a3c34]/15 hover:ring-[#1a3c34]/40"
                                    }`}
                                >
                                  {k === "upsize" ? <ChevronsUp className="size-3.5" /> : <Plus className="size-3.5" />}
                                  {t(k === "upsize" ? "home_upgrade_benefit_upsize" : "home_upgrade_benefit_topping")}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mt-2.5 space-y-1 border-t border-black/[0.05] bg-white/60 px-3.5 py-2">
                          {lines.map((l, i) => (
                            <p key={i} className={`flex items-start gap-1.5 text-[11px] font-medium leading-snug ${toneCls[l.tone]}`}>
                              <l.Icon className="mt-px size-3.5 shrink-0" />
                              {l.text}
                            </p>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {/* Options */}
                  {optionGroups.length > 0 && (
                    <div className="space-y-4">
                      {optionGroups.map((grp) => {
                        const isSize = isSizeGroup(grp.name, grp.values.map((v) => v.label));
                        return (
                          <div key={grp.id} className="space-y-2">
                            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                              {getDisplayName(grp, locale)}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {grp.values.map((v) => {
                                const isSelected = selectedOptions[grp.name] === v.label;
                                const shown = isSize ? sizeDeltaFor(v) : v.priceDelta;
                                const reduced = shown < v.priceDelta;
                                return (
                                  <button
                                    key={v.label}
                                    type="button"
                                    onClick={() => {
                                      if (isSize && exclusive) {
                                        if (owner === "topping") setFreePick("topping");
                                        else if (v.priceDelta > 0 && sizeEligible(pricingPromos, cupBase, v.priceDelta)) setFreePick("upsize");
                                      }
                                      setSelectedOptions((prev) => ({ ...prev, [grp.name]: v.label }));
                                    }}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-all ${isSelected
                                      ? "border-kun-products-forest bg-kun-products-forest/10 text-kun-products-forest"
                                      : "border-black/10 bg-white text-foreground hover:border-black/20"
                                      }`}
                                  >
                                    {getValueLabel(v, locale)}
                                    {v.priceDelta > 0 && (
                                      <span className={`text-xs tabular-nums ${isSelected ? "text-kun-products-forest/70" : "text-muted"}`}>
                                        {reduced && <s className="mr-1 opacity-60">+{formatVnd(v.priceDelta)}</s>}
                                        {reduced ? (
                                          shown === 0 ? (
                                            <b className="font-bold text-emerald-600">{formatVnd(0)}</b>
                                          ) : (
                                            `+${formatVnd(shown)}`
                                          )
                                        ) : (
                                          `+${formatVnd(v.priceDelta)}`
                                        )}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                      <div className="my-3 h-px bg-black/[0.06]" />
                    </div>
                  )}

                  {/* Toppings — radio style, max 1 */}
                  {toppings.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between">
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                          {t("extra_toppings")}
                        </p>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold tabular-nums text-muted">
                            {selectedToppings.size}/3
                          </span>
                          {selectedToppings.size > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedToppings(new Set())}
                              className="text-[11px] font-medium text-muted hover:text-foreground transition-colors"
                            >
                              {t("remove")}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="overscroll-contain rounded-xl grid grid-cols-1 gap-1.5">
                        {toppings.map((top) => {
                          const isActive = selectedToppings.has(top.id);
                          const shownPrice = toppingPriceFor(top);
                          const toppingReduced = shownPrice < top.price;
                          return (
                            <button
                              key={top.id}
                              type="button"
                              onClick={() => toggleTopping(top.id, isActive)}
                              className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${isActive
                                ? "border-kun-products-forest/40 bg-kun-products-forest/8 text-kun-products-forest"
                                : "border-black/[0.07] bg-surface-card/40 text-foreground hover:border-black/15"
                                }`}
                            >
                              {top.imageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element -- topping photos come from arbitrary CDNs (Grab) not in next.config remotePatterns
                                <img
                                  src={top.imageUrl}
                                  alt=""
                                  loading="lazy"
                                  className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-black/[0.06]"
                                />
                              )}
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                                {getDisplayName(top, locale)}
                              </span>
                              <span className={`shrink-0 text-[12px] tabular-nums font-semibold ${isActive ? "text-kun-products-forest" : "text-muted"}`}>
                                {toppingReduced && <s className="mr-1 font-medium opacity-60">+{formatVnd(top.price)}</s>}
                                {toppingReduced ? (
                                  shownPrice === 0 ? (
                                    <span className="text-emerald-600">{formatVnd(0)}</span>
                                  ) : (
                                    `+${formatVnd(shownPrice)}`
                                  )
                                ) : (
                                  `+${formatVnd(top.price)}`
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Note */}
                  <div className="mt-4 space-y-1.5">
                    <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                      <StickyNote className="size-3" />
                      {t("note")}
                    </label>
                    <input
                      type="text"
                      name="item-note"
                      autoComplete="off"
                      spellCheck={false}
                      data-1p-ignore
                      data-lpignore="true"
                      data-form-type="other"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={notePlaceholder ?? t("note_placeholder")}
                      className="h-10 w-full rounded-xl border border-black/[0.09] bg-white px-3.5 text-[13px] text-foreground placeholder:text-muted/60 focus:border-kun-primary focus:outline-none focus:ring-2 focus:ring-kun-primary/20"
                    />
                  </div>
                </div>

                {/* Sticky footer */}
                <div className="shrink-0 border-t border-black/[0.06] bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
                  <div className="mb-3 flex items-center justify-between gap-4">
                    <div className="flex items-center rounded-full border border-black/[0.09] bg-surface-card/40">
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        disabled={quantity <= 1}
                        className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-black/[0.05] disabled:opacity-35"
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <span className="w-8 text-center text-sm font-bold tabular-nums">{quantity}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => q + 1)}
                        className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-black/[0.05]"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] text-muted">{t("total")}</p>
                      <AnimatePresence mode="wait">
                        <motion.p
                          key={totalPrice}
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          transition={{ duration: 0.15 }}
                          className="text-lg font-black tabular-nums text-kun-products-forest"
                        >
                          {formatVnd(totalPrice)}
                        </motion.p>
                      </AnimatePresence>
                      {lineSaved > 0 && (
                        <p className="text-[11px] font-semibold text-emerald-600">
                          {t("quickadd_promo_saved", { amount: formatVnd(lineSaved) })}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* CTA */}
                  <button
                    type="button"
                    disabled={isSoldOut || isPending}
                    onClick={handleSubmit}
                    className={`flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold shadow-lg transition-all disabled:opacity-60 ${addedFeedback
                      ? "bg-emerald-600 text-white shadow-emerald-200"
                      : "bg-kun-products-forest text-white hover:opacity-90 shadow-kun-products-forest/25"
                      }`}
                  >
                    {isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : isGroupOrderMode ? (
                      <>
                        <Check className="size-4" />
                        {confirmLabel ?? (groupInitial ? t("group_update_item_btn") : t("group_add_item_btn"))}
                      </>
                    ) : addedFeedback ? (
                      <>
                        <Check className="size-4" />
                        {t("added_to_cart")}
                      </>
                    ) : isEditMode ? (
                      <>
                        <Check className="size-4" />
                        {t("save_changes")}
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="size-4" />
                        {isSoldOut ? t("sold_out") : t("add_to_cart")}
                      </>
                    )}
                  </button>

                  {/* View detail link — only in regular add mode */}
                  {!isEditMode && !isGroupOrderMode && (
                    <Link
                      href={`${ROUTES.MENU}/${resolvedProduct.slug}`}
                      onClick={onClose}
                      className="mt-2.5 flex items-center justify-center gap-1.5 text-[12px] font-medium text-muted transition-colors hover:text-kun-products-forest"
                    >
                      {t("see_all")}
                      <ArrowRight className="size-3" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
