"use client";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ApiCartItem } from "@/services/cart/types";
import { cartItemCup, effectivePromos, previewFree, promosForChannel, type PromoChannel } from "@/lib/free-upgrade";
import { fetchActiveFreeUpgrades } from "./api";

/** Đã lọc theo quy tắc "mỗi kênh 1 chiến dịch" nên PerksHub, modal, giỏ hàng, thanh toán dùng chung. */
export function useFreeUpgradesQuery() {
  return useQuery({
    queryKey: ["free-upgrades", "active"],
    queryFn: fetchActiveFreeUpgrades,
    staleTime: 5 * 60_000,
    select: effectivePromos,
  });
}

/** Xem trước ưu đãi cho danh sách dòng giỏ hàng (giỏ: chưa biết kênh; thanh toán: truyền kênh). */
export function useFreeUpgradePreview(items: ApiCartItem[], channel?: PromoChannel) {
  const { data: all = [] } = useFreeUpgradesQuery();
  return useMemo(() => {
    const promos = promosForChannel(all, channel);
    const r = previewFree(
      promos,
      items.map((i) => ({ id: i.id, quantity: i.quantity, cup: cartItemCup(i) })),
    );
    return { ...r, promo: promos[0] ?? null };
  }, [all, channel, items]);
}