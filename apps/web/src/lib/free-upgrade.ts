import type { FreeUpgradePromo } from "@/services/free-upgrade/api";
import { computeOptionSurcharge, normalizeOptionGroups } from "./product-options";
import { ApiCartItem } from "@/services/cart/types";

export type PromoChannel = "delivery" | "pickup" | "table" | "group";
export type Cup = {
  unitPrice: number;
  sizeDelta: number;
  toppingPrices: number[]
  prefer?: "upsize" | "topping";
};
type OptionGroup = { name: string; values: Array<{ label: string; priceDelta: number }> };

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase().trim();
const TOKEN = "(?:x{0,2}s|m|x{0,2}l)";
const NAME_RE = new RegExp(`\\b(?:size|kich co)\\b|(?:^|\\s)${TOKEN}(?:[-/]${TOKEN})+(?:\\s|$)`);
const VALUE_RE = new RegExp(`^(?:ly\\s+)?${TOKEN}$`);

export function isSizeGroup(name: string, labels: string[]): boolean {
  if (NAME_RE.test(norm(name))) return true;
  return labels.length > 0 && labels.every((l) => VALUE_RE.test(norm(l)));
}

export function sizeDeltaOfSelection(groups: OptionGroup[], selected: Record<string, string>): number {
  let sum = 0;
  for (const g of groups) {
    if (!isSizeGroup(g.name, g.values.map((v) => v.label))) continue;
    sum += g.values.find((v) => v.label === selected[g.name])?.priceDelta ?? 0;
  }
  return sum;
}

const CHANNELS: PromoChannel[] = ["delivery", "pickup", "table", "group"];

/** Mỗi kênh chỉ có 1 chiến dịch (mới nhất, đứng đầu danh sách API); thu gọn `channels` về các kênh mà nó thắng. */
export function effectivePromos(promos: FreeUpgradePromo[]): FreeUpgradePromo[] {
  const won = new Map<string, PromoChannel[]>();
  for (const c of CHANNELS) {
    const w = promos.find((p) => p.channels.includes(c));
    if (w) won.set(w.id, [...(won.get(w.id) ?? []), c]);
  }
  return promos.filter((p) => won.has(p.id)).map((p) => ({ ...p, channels: won.get(p.id)! }));
}

export function promosForChannel(promos: FreeUpgradePromo[], channel?: PromoChannel) {
  if (channel) return promos.filter((p) => p.channels.includes(channel));
  // Chưa biết kênh (thêm vào giỏ): lấy chiến dịch mới nhất áp dụng cho ít nhất một kênh thường.
  const w = promos.find((p) => p.channels.some((c) => c !== "group"));
  return w ? [w] : [];
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Giá ly gốc để xét "giá ly tối đa": không tính phụ thu size và topping. */
export const cupBasePrice = (cup: Cup) => cup.unitPrice - cup.sizeDelta - sum(cup.toppingPrices);

const gateOk = (p: FreeUpgradePromo, base: number) => !(p.maxDrinkPrice > 0 && base > p.maxDrinkPrice);

const within = (price: number, c: number) => c <= 0 || price <= c;

const claimsUpsize = (p: FreeUpgradePromo, base: number, sizeDelta: number) =>
  p.freeUpsize && gateOk(p, base) && sizeDelta > 0 && within(sizeDelta, p.maxUpsizeValue);

function perPromo(p: FreeUpgradePromo, cup: Cup) {
  const base = cupBasePrice(cup);
  if (!gateOk(p, base)) return { upsize: 0, topping: 0 };
  const upsize = claimsUpsize(p, base, cup.sizeDelta) ? cup.sizeDelta : 0;
  const topping = p.freeTopping
    ? (cup.toppingPrices.find((x) => x > 0 && within(x, p.maxToppingValue)) ?? 0)
    : 0;
  if (p.allowBoth || upsize === 0 || topping === 0) return { upsize, topping };
  return cup.prefer === "topping" ? { upsize: 0, topping } : { upsize, topping: 0 };
}

/** Size này có đủ điều kiện miễn phí không (giá ≤ limit). */
export function sizeEligible(promos: FreeUpgradePromo[], base: number, price: number): boolean {
  return price > 0 && promos.some((p) => p.freeUpsize && gateOk(p, base) && within(price, p.maxUpsizeValue));
}

/** Size đang chọn đã chiếm suất ưu đãi nên topping không còn được miễn phí (chế độ "chỉ 1 trong 2"). */
export function upsizeBlocksTopping(promos: FreeUpgradePromo[], base: number, sizeDelta: number): boolean {
  return promos.some((p) => p.freeTopping && !p.allowBoth && claimsUpsize(p, base, sizeDelta));
}

/** Topping này có đủ điều kiện dùng suất miễn phí không (chưa xét suất topping đã bị chiếm). */
export function toppingEligible(promos: FreeUpgradePromo[], base: number, price: number, sizeDelta = 0): boolean {
  return (
    price > 0 &&
    promos.some(
      (p) =>
        p.freeTopping &&
        gateOk(p, base) &&
        within(price, p.maxToppingValue) &&
        (p.allowBoth || !claimsUpsize(p, base, sizeDelta)),
    )
  );
}

/** Tiền được miễn phí trên MỘT ly (ly đầu tiên của đơn). */
export function cupFree(promos: FreeUpgradePromo[], cup: Cup) {
  let upsize = 0;
  let topping = 0;
  for (const p of promos) {
    const r = perPromo(p, cup);
    upsize += r.upsize;
    topping += r.topping;
  }
  return { upsize, topping };
}

/** Tổng tiền được miễn phí cho cả dòng, theo hạn mức số ly mỗi đơn. */
export function lineFree(promos: FreeUpgradePromo[], cup: Cup, quantity: number): number {
  return promos.reduce((s, p) => {
    const r = perPromo(p, cup);
    return s + (r.upsize + r.topping) * Math.min(quantity, p.maxCupsPerOrder);
  }, 0);
}

export type FreeFlags = { sizeFree: boolean; freeToppingId: string | null };

export function cartItemFreeFlags(
  item: ApiCartItem,
  promos: FreeUpgradePromo[],
  saved: number,
): FreeFlags {
  if (saved <= 0 || promos.length === 0) return { sizeFree: false, freeToppingId: null };
  const cup = cartItemCup(item);
  const unit = cupFree(promos, cup);
  const idx = unit.topping > 0 ? cup.toppingPrices.findIndex((p) => p === unit.topping) : -1;
  return {
    sizeFree: unit.upsize > 0,
    freeToppingId: idx >= 0 ? (item.toppings?.[idx]?.toppingId ?? null) : null,
  };
}

/** Cup của một dòng giỏ hàng, cùng cách tính với modal và API. */
export function cartItemCup(item: ApiCartItem): Cup {
  const base = Number(item.product.finalPrice) || Number(item.product.price) || 0;
  const groups = normalizeOptionGroups(item.product.optionGroups);
  const toppingPrices = (item.toppings ?? []).map((t) => Number(t.topping?.price ?? 0));
  return {
    unitPrice: base + computeOptionSurcharge(groups, item.selectedOptions) + sum(toppingPrices),
    sizeDelta: sizeDeltaOfSelection(groups, item.selectedOptions),
    toppingPrices,
    prefer: item.freePick ?? undefined,
  };
}

/** Xem trước ưu đãi cho cả đơn: hạn mức số ly dùng chung, tính theo thứ tự các dòng (giống API). */
export function previewFree(
  promos: FreeUpgradePromo[],
  lines: Array<{ id: string; quantity: number; cup: Cup }>,
) {
  const perLine = new Map<string, number>();
  let total = 0;
  for (const p of promos) {
    let cupsLeft = p.maxCupsPerOrder;
    for (const l of lines) {
      if (cupsLeft <= 0) break;
      const r = perPromo(p, l.cup);
      const per = r.upsize + r.topping;
      if (per <= 0) continue;
      const cups = Math.min(l.quantity, cupsLeft);
      perLine.set(l.id, (perLine.get(l.id) ?? 0) + per * cups);
      total += per * cups;
      cupsLeft -= cups;
    }
  }
  return { total, perLine };
}