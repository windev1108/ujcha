import { randomUUID } from 'node:crypto';

// ─── Inline option group helpers ──────────────────────────────────────────────

export type NormalizedOptionValue = {
  label: string;
  priceDelta: number;
  isDefault?: boolean;
  nameTranslation?: Record<string, string>;
};

export type NormalizedOptionGroup = {
  id: string;
  name: string;
  nameTranslation?: Record<string, string>;
  selectionMin: number;
  selectionMax: number;
  values: NormalizedOptionValue[];
};

export type NormalizedTopping = {
  id: string;
  name: string;
  nameTranslation?: Record<string, string>;
  imageUrl?: string;
  price: number;
  isActive: boolean;
};

interface OrderAddressFallbackSource {
  address?: {
    lat: number | null;
    lng: number | null;
    fullAddress?: string;
    [key: string]: any;
  } | null;
  guestDeliveryAddress?: string | null;
  guestDeliveryLat?: number | null;
  guestDeliveryLng?: number | null;
  earnedPoints?: number;
  isGroupOrder?: boolean;
  groupOrderToken?: string | null;
}

export function withGuestAddressFallback<T extends OrderAddressFallbackSource>(
  order: T,
): T {
  if (order.address) return order;

  if (order.guestDeliveryLat == null && order.guestDeliveryLng == null) {
    return order;
  }

  return {
    ...order,
    address: {
      fullAddress: order.guestDeliveryAddress ?? null,
      lat: order.guestDeliveryLat ?? null,
      lng: order.guestDeliveryLng ?? null,
      note: null,
    },
  } as T;
}
export function normalizeOptionGroupValues(
  raw: unknown,
): NormalizedOptionValue[] {
  if (!Array.isArray(raw)) return [];
  const byLabel = new Map<string, NormalizedOptionValue>();
  let defaultAssigned = false;
  (raw as unknown[]).forEach((v) => {
    if (typeof v === 'string') {
      const label = v.trim();
      if (label && !byLabel.has(label))
        byLabel.set(label, { label, priceDelta: 0 });
    } else if (v && typeof v === 'object' && 'label' in v) {
      const label = String((v as { label: unknown }).label).trim();
      if (!label) return;
      const rawPd = (v as { priceDelta?: unknown }).priceDelta;
      const priceDelta =
        rawPd !== undefined && rawPd !== null && Number.isFinite(Number(rawPd))
          ? Math.min(1e12, Math.max(0, Math.round(Number(rawPd) * 100) / 100))
          : 0;
      const rawIsDefault = (v as { isDefault?: unknown }).isDefault === true;
      const isDefault = rawIsDefault && !defaultAssigned;
      if (isDefault) defaultAssigned = true;
      const rawNt = (v as { nameTranslation?: unknown }).nameTranslation;
      const nameTranslation =
        rawNt && typeof rawNt === 'object'
          ? normalizeTranslation(rawNt as Record<string, string>)
          : undefined;
      if (!byLabel.has(label))
        byLabel.set(label, {
          label,
          priceDelta,
          ...(isDefault ? { isDefault: true } : {}),
          ...(nameTranslation && Object.keys(nameTranslation).length
            ? { nameTranslation }
            : {}),
        });
    }
  });
  return [...byLabel.values()];
}

/** Normalize inline optionGroups array (per-product format). */
export function normalizeInlineOptionGroups(
  raw: unknown,
): NormalizedOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedOptionGroup[] = [];
  for (const g of raw as Record<string, unknown>[]) {
    if (!g || typeof g !== 'object') continue;
    const name = String(g.name ?? '').trim();
    if (!name) continue;
    const id = String(g.id ?? '').trim() || randomUUID();
    const selectionMin =
      typeof g.selectionMin === 'number' ? Math.max(0, g.selectionMin) : 1;
    const selectionMax =
      typeof g.selectionMax === 'number' ? Math.max(1, g.selectionMax) : 1;
    const values = normalizeOptionGroupValues(g.values);
    if (values.length === 0) continue;
    const rawNt = g.nameTranslation;
    const nameTranslation =
      rawNt && typeof rawNt === 'object'
        ? normalizeTranslation(rawNt as Record<string, string>)
        : undefined;
    out.push({
      id,
      name,
      ...(nameTranslation && Object.keys(nameTranslation).length
        ? { nameTranslation }
        : {}),
      selectionMin,
      selectionMax,
      values,
    });
  }
  return out;
}

/** Normalize inline toppings array (per-product format). */
export function normalizeInlineToppings(raw: unknown): NormalizedTopping[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedTopping[] = [];
  for (const t of raw as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object') continue;
    const name = String(t.name ?? '').trim();
    if (!name) continue;
    const id = String(t.id ?? '').trim() || randomUUID();
    const price = Number.isFinite(Number(t.price))
      ? Math.max(0, Number(t.price))
      : 0;
    const isActive = t.isActive !== false;
    const rawNt = t.nameTranslation;
    const nameTranslation =
      rawNt && typeof rawNt === 'object'
        ? normalizeTranslation(rawNt as Record<string, string>)
        : undefined;
    const rawImg = typeof t.imageUrl === 'string' ? t.imageUrl.trim() : '';
    const imageUrl = /^https?:\/\//i.test(rawImg) ? rawImg : undefined;
    out.push({
      id,
      name,
      ...(nameTranslation && Object.keys(nameTranslation).length
        ? { nameTranslation }
        : {}),
      ...(imageUrl ? { imageUrl } : {}),
      price,
      isActive,
    });
  }
  return out;
}

/** Normalize translation map — strip empty values, limit to known locales. */
export function normalizeTranslation(
  raw: Record<string, string> | undefined,
): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [locale, val] of Object.entries(raw)) {
    const v = typeof val === 'string' ? val.trim() : '';
    if (v && locale.length <= 8) out[locale] = v;
  }
  return out;
}

export function normalizeImageUrls(urls: string[] | undefined): string[] {
  if (!urls?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    const t = u.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 20) break;
  }
  return out;
}

export function clampDiscountPercent(
  n: number | undefined,
  fallback = 0,
): number {
  if (n === undefined || Number.isNaN(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** Compute effective discounted price, rounded to nearest 1000 VND (≥500 rounds up). */
export function computeFinalPrice(
  price: unknown,
  discountPercent: number,
): number {
  const base = parseFloat(String(price));
  if (!Number.isFinite(base)) return 0;
  if (!discountPercent) return base;
  return Math.round((base * (1 - discountPercent / 100)) / 1000) * 1000;
}

export function resolveDiscountPercent(
  productDiscount: number | null | undefined,
  globalDiscount: number | null | undefined,
): number {
  const p = productDiscount ?? 0;
  return p > 0 ? p : (globalDiscount ?? 0);
}

const SOLD_COUNT_MIN = 10;
const SOLD_COUNT_BOOST = 10;

export function withSoldCount<T extends { id: string }>(
  product: T,
  soldCounts: Record<string, number>,
): T & { soldCount: number } {
  const raw = soldCounts[product.id] ?? 0;
  const soldCount = raw > 0 ? raw + SOLD_COUNT_BOOST : SOLD_COUNT_MIN;
  return { ...product, soldCount };
}

/** Bán chạy nhất lên đầu; hoà lượt bán thì ưu tiên badge isBestSeller, sau đó tên A-Z. */
export function sortBySales<
  T extends { soldCount: number; isBestSeller: boolean; name: string },
>(products: T[]): T[] {
  return [...products].sort((a, b) => {
    if (b.soldCount !== a.soldCount) return b.soldCount - a.soldCount;
    if (a.isBestSeller !== b.isBestSeller) return a.isBestSeller ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function toppingNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function vnMinutesOfDay(date: Date): number {
  const vn = new Date(date.getTime() + 7 * 3600_000);
  return vn.getUTCHours() * 60 + vn.getUTCMinutes();
}

export function minutesToHHmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Hỗ trợ khung giờ qua đêm (VD: mở 18:00, đóng 02:00). Bằng nhau = mở 24/24. */
export function isWithinStoreHours(
  openMinutes: number,
  closeMinutes: number,
  nowMinutes: number,
): boolean {
  if (openMinutes === closeMinutes) return true;
  if (openMinutes < closeMinutes) {
    return nowMinutes >= openMinutes && nowMinutes < closeMinutes;
  }
  return nowMinutes >= openMinutes || nowMinutes < closeMinutes;
}

export function buildScopeKey(
  conditions: { group: string; value: string }[],
): string {
  if (conditions.length === 0) return 'ALL';
  return [...conditions]
    .sort((a, b) => a.group.localeCompare(b.group))
    .map((c) => `${c.group}::${c.value}`)
    .join('|');
}

const PRICING_INTERNAL_KEYS = [
  'costPrice',
  'autoPrice',
  'pricingMode',
  'pricingMarginPercent',
  'pricingSnapshotJson',
  'pricingComputedAt',
  'recipeNote',
] as const;

/** Bỏ các cột giá vốn / giá tự động trước khi trả ra API công khai. */
export function stripPricingInternals<T extends object>(row: T) {
  const out = { ...row } as Record<string, unknown>;
  for (const k of PRICING_INTERNAL_KEYS) delete out[k];
  return out as Omit<T, (typeof PRICING_INTERNAL_KEYS)[number]>;
}

/** Giá cơ bản hiệu lực (trước giảm giá): fixed → Product.price; ngược lại autoPrice ?? price. */
export function effectiveBasePrice<P>(p: {
  pricingMode?: string | null;
  price: P;
  autoPrice?: P | null;
}): P {
  if (p.pricingMode === 'fixed') return p.price;
  return p.autoPrice ?? p.price;
}

/** Trả CÙNG shape, chỉ thay `price` bằng giá hiệu lực. Phải gọi TRƯỚC stripPricingInternals. */
export function applyEffectivePricing<
  T extends {
    price: unknown;
    pricingMode?: string | null;
    autoPrice?: unknown;
  },
>(row: T): T {
  if (row.pricingMode === 'fixed' || row.autoPrice == null) return row;
  return { ...row, price: row.autoPrice };
}
