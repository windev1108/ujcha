import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  GroupDiscountTier,
  GroupHostRewardConfig,
  GroupPromoConfig,
  GroupPromoPolicy,
} from './group-promo.types';

export const MAX_TIERS = 20;
export const MAX_PARTICIPANTS_THRESHOLD = 100;
export const MAX_VND_AMOUNT = 1_000_000_000;
export const MAX_FIXED_DISCOUNT = 10_000_000;

/** Giá trị gợi ý cho cài đặt mới — thưởng host mặc định TẮT để không đổi hành vi production. */
export const DEFAULT_HOST_REWARD: GroupHostRewardConfig = {
  isEnabled: false,
  minParticipants: 5,
  minSubtotal: 300_000,
  maxRetailPrice: 45_000,
  eligibleProductIds: [],
  eligibleCategoryIds: [],
  maxRewardsPerHostPer30Days: 0,
  startsAt: null,
  endsAt: null,
};

export const DEFAULT_POLICY: GroupPromoPolicy = {
  minParticipantSubtotal: 0,
  maxDiscountAmount: 0,
  maxDiscountPercent: 0,
};

function obj(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function idList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()))];
}

/**
 * Chuẩn hoá một bậc giảm giá đã lưu. Bản ghi cũ `{ minParticipants, discountPercent }`
 * được hiểu là bậc % không có ngưỡng tiền — giữ nguyên giá trị production hiện tại.
 */
export function normalizeTier(raw: unknown, index: number): GroupDiscountTier {
  const r = obj(raw);
  const isLegacy = r.discountType === undefined && r.discountPercent !== undefined;
  const discountType = r.discountType === 'fixed' ? 'fixed' : 'percent';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `legacy-${index}`,
    label: typeof r.label === 'string' && r.label.trim() ? r.label.trim() : null,
    minParticipants: Math.max(0, Math.floor(num(r.minParticipants, 0))),
    minSubtotal: Math.max(0, Math.floor(num(r.minSubtotal, 0))),
    discountType,
    discountValue: Math.max(
      0,
      num(isLegacy ? r.discountPercent : r.discountValue, 0),
    ),
    maxDiscountAmount: Math.max(0, Math.floor(num(r.maxDiscountAmount, 0))),
    isEnabled: r.isEnabled === undefined ? true : r.isEnabled === true,
    startsAt: isoOrNull(r.startsAt),
    endsAt: isoOrNull(r.endsAt),
  };
}

export function normalizeHostReward(raw: unknown): GroupHostRewardConfig {
  const r = obj(raw);
  const d = DEFAULT_HOST_REWARD;
  return {
    isEnabled: r.isEnabled === true,
    minParticipants: Math.max(0, Math.floor(num(r.minParticipants, d.minParticipants))),
    minSubtotal: Math.max(0, Math.floor(num(r.minSubtotal, d.minSubtotal))),
    maxRetailPrice: Math.max(0, Math.floor(num(r.maxRetailPrice, d.maxRetailPrice))),
    eligibleProductIds: idList(r.eligibleProductIds),
    eligibleCategoryIds: idList(r.eligibleCategoryIds),
    maxRewardsPerHostPer30Days: Math.max(
      0,
      Math.floor(num(r.maxRewardsPerHostPer30Days, d.maxRewardsPerHostPer30Days)),
    ),
    startsAt: isoOrNull(r.startsAt),
    endsAt: isoOrNull(r.endsAt),
  };
}

export function normalizePolicy(raw: unknown): GroupPromoPolicy {
  const r = obj(raw);
  return {
    minParticipantSubtotal: Math.max(0, Math.floor(num(r.minParticipantSubtotal, 0))),
    maxDiscountAmount: Math.max(0, Math.floor(num(r.maxDiscountAmount, 0))),
    maxDiscountPercent: Math.min(100, Math.max(0, num(r.maxDiscountPercent, 0))),
  };
}

export function normalizePromoConfig(raw: {
  discountTiersJson?: unknown;
  hostRewardJson?: unknown;
  policyJson?: unknown;
}): GroupPromoConfig {
  const tiers = Array.isArray(raw.discountTiersJson)
    ? raw.discountTiersJson.map((t, i) => normalizeTier(t, i))
    : [];
  return {
    tiers,
    hostReward: normalizeHostReward(raw.hostRewardJson),
    policy: normalizePolicy(raw.policyJson),
  };
}

function fail(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

function assertInt(v: number, min: number, max: number, code: string, label: string) {
  if (!Number.isInteger(v) || v < min || v > max) {
    fail(code, `${label} phải là số nguyên trong khoảng ${min}–${max}.`);
  }
}

function assertWindow(startsAt: string | null, endsAt: string | null, code: string) {
  if (startsAt && endsAt && new Date(startsAt) >= new Date(endsAt)) {
    fail(code, 'Ngày bắt đầu phải trước ngày kết thúc.');
  }
}

function windowsOverlap(
  a: { startsAt: string | null; endsAt: string | null },
  b: { startsAt: string | null; endsAt: string | null },
): boolean {
  const aStart = a.startsAt ? Date.parse(a.startsAt) : -Infinity;
  const aEnd = a.endsAt ? Date.parse(a.endsAt) : Infinity;
  const bStart = b.startsAt ? Date.parse(b.startsAt) : -Infinity;
  const bEnd = b.endsAt ? Date.parse(b.endsAt) : Infinity;
  return aStart < bEnd && bStart < aEnd;
}

/** Validate dữ liệu admin gửi lên; trả về bản đã chuẩn hoá (có id cho bậc mới). */
export function validateTiers(input: unknown[]): GroupDiscountTier[] {
  if (input.length > MAX_TIERS) {
    fail('GROUP_TIER_TOO_MANY', `Tối đa ${MAX_TIERS} bậc giảm giá.`);
  }
  const tiers = input.map((raw, i) => {
    const t = normalizeTier(raw, i);
    const r = obj(raw);
    if (typeof r.id !== 'string' || !r.id) t.id = randomUUID();
    if (r.discountType !== undefined && r.discountType !== 'percent' && r.discountType !== 'fixed') {
      fail('GROUP_TIER_INVALID_TYPE', 'Loại giảm giá không hợp lệ.');
    }
    const rawValue = num(r.discountValue ?? r.discountPercent, NaN);
    if (!Number.isFinite(rawValue)) {
      fail('GROUP_TIER_INVALID_VALUE', 'Giá trị giảm giá không hợp lệ.');
    }
    assertInt(num(r.minParticipants, NaN), 2, MAX_PARTICIPANTS_THRESHOLD, 'GROUP_TIER_INVALID_PARTICIPANTS', 'Số người tối thiểu');
    assertInt(num(r.minSubtotal ?? 0, NaN), 0, MAX_VND_AMOUNT, 'GROUP_TIER_INVALID_SUBTOTAL', 'Tổng tiền tối thiểu');
    assertInt(num(r.maxDiscountAmount ?? 0, NaN), 0, MAX_VND_AMOUNT, 'GROUP_TIER_INVALID_CAP', 'Giảm tối đa');
    if (t.discountType === 'percent' && !(rawValue > 0 && rawValue <= 100)) {
      fail('GROUP_TIER_INVALID_PERCENT', 'Phần trăm giảm phải lớn hơn 0 và không quá 100.');
    }
    if (t.discountType === 'fixed') {
      assertInt(rawValue, 1, MAX_FIXED_DISCOUNT, 'GROUP_TIER_INVALID_FIXED', 'Số tiền giảm');
    }
    assertWindow(t.startsAt, t.endsAt, 'GROUP_TIER_INVALID_WINDOW');
    return t;
  });

  const ids = new Set<string>();
  for (const t of tiers) {
    if (ids.has(t.id)) fail('GROUP_TIER_DUPLICATE_ID', 'Trùng mã bậc giảm giá.');
    ids.add(t.id);
  }

  // Hai bậc bật cùng ngưỡng và trùng thời gian là mâu thuẫn: không rõ admin muốn mức nào.
  const enabled = tiers.filter((t) => t.isEnabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      if (
        a.minParticipants === b.minParticipants &&
        a.minSubtotal === b.minSubtotal &&
        windowsOverlap(a, b)
      ) {
        fail(
          'GROUP_TIER_CONFLICT',
          `Hai bậc đang bật có cùng điều kiện (${a.minParticipants} người, ${a.minSubtotal}đ) trong cùng thời gian.`,
        );
      }
    }
  }

  return [...tiers].sort(
    (a, b) => a.minParticipants - b.minParticipants || a.minSubtotal - b.minSubtotal,
  );
}

export function validateHostReward(input: unknown): GroupHostRewardConfig {
  const r = obj(input);
  const c = normalizeHostReward(input);
  assertInt(num(r.minParticipants ?? c.minParticipants, NaN), 2, MAX_PARTICIPANTS_THRESHOLD, 'GROUP_REWARD_INVALID_PARTICIPANTS', 'Số người tối thiểu');
  assertInt(num(r.minSubtotal ?? c.minSubtotal, NaN), 0, MAX_VND_AMOUNT, 'GROUP_REWARD_INVALID_SUBTOTAL', 'Tổng tiền tối thiểu');
  assertInt(num(r.maxRetailPrice ?? c.maxRetailPrice, NaN), 0, MAX_FIXED_DISCOUNT, 'GROUP_REWARD_INVALID_PRICE', 'Giá ly tối đa');
  assertInt(num(r.maxRewardsPerHostPer30Days ?? c.maxRewardsPerHostPer30Days, NaN), 0, 100, 'GROUP_REWARD_INVALID_LIMIT', 'Giới hạn thưởng');
  assertWindow(c.startsAt, c.endsAt, 'GROUP_REWARD_INVALID_WINDOW');
  if (c.isEnabled && c.eligibleProductIds.length === 0 && c.eligibleCategoryIds.length === 0) {
    fail('GROUP_REWARD_NO_ELIGIBLE_PRODUCTS', 'Cần chọn ít nhất một sản phẩm hoặc danh mục đồ uống được đổi thưởng.');
  }
  return c;
}

export function validatePolicy(input: unknown): GroupPromoPolicy {
  const r = obj(input);
  const p = normalizePolicy(input);
  assertInt(num(r.minParticipantSubtotal ?? 0, NaN), 0, MAX_VND_AMOUNT, 'GROUP_POLICY_INVALID_MIN_SUBTOTAL', 'Tiền món tối thiểu mỗi thành viên');
  assertInt(num(r.maxDiscountAmount ?? 0, NaN), 0, MAX_VND_AMOUNT, 'GROUP_POLICY_INVALID_CAP', 'Trần giảm giá');
  const pct = num(r.maxDiscountPercent ?? 0, NaN);
  if (!(pct >= 0 && pct <= 100)) {
    fail('GROUP_POLICY_INVALID_PERCENT', 'Trần % giảm phải trong khoảng 0–100.');
  }
  return p;
}
