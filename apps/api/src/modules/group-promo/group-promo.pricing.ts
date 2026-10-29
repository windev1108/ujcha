import type {
  AppliedTier,
  GroupDiscountTier,
  GroupHostRewardConfig,
  GroupPricing,
  GroupPromoConfig,
  GroupPromoPolicy,
  HostRewardCandidate,
  HostRewardEvaluation,
  NextTierHint,
  ParticipantPricing,
  PricingParticipantInput,
} from './group-promo.types';

export function isWithinWindow(
  w: { startsAt: string | null; endsAt: string | null },
  now: Date,
): boolean {
  const t = now.getTime();
  if (w.startsAt && t < Date.parse(w.startsAt)) return false;
  if (w.endsAt && t >= Date.parse(w.endsAt)) return false;
  return true;
}

/** Số tiền giảm của một bậc trên tổng tiền món, đã áp trần của bậc + chính sách chung. */
export function tierDiscountAmount(
  tier: GroupDiscountTier,
  subtotal: number,
  policy: GroupPromoPolicy,
): number {
  if (subtotal <= 0) return 0;
  let amount =
    tier.discountType === 'percent'
      ? Math.round((subtotal * tier.discountValue) / 100)
      : Math.round(tier.discountValue);
  if (tier.maxDiscountAmount > 0) amount = Math.min(amount, tier.maxDiscountAmount);
  if (policy.maxDiscountAmount > 0) amount = Math.min(amount, policy.maxDiscountAmount);
  if (policy.maxDiscountPercent > 0) {
    amount = Math.min(amount, Math.floor((subtotal * policy.maxDiscountPercent) / 100));
  }
  return Math.max(0, Math.min(amount, subtotal));
}

/**
 * Chọn bậc: trong các bậc đủ điều kiện, bậc cho số tiền giảm lớn nhất thắng.
 * Hoà → bậc có ngưỡng người cao hơn, rồi ngưỡng tiền cao hơn, rồi id nhỏ hơn
 * (đảm bảo kết quả không phụ thuộc thứ tự lưu).
 */
export function selectTier(
  tiers: GroupDiscountTier[],
  participantCount: number,
  subtotal: number,
  policy: GroupPromoPolicy,
  now: Date,
  /** Cơ sở tính tiền giảm (tiền món trừ ly thưởng); ngưỡng vẫn xét trên tổng tiền món. */
  discountBase: number = subtotal,
): { tier: GroupDiscountTier; amount: number } | null {
  let best: { tier: GroupDiscountTier; amount: number } | null = null;
  for (const tier of tiers) {
    if (!tier.isEnabled || !isWithinWindow(tier, now)) continue;
    if (participantCount < tier.minParticipants || subtotal < tier.minSubtotal) continue;
    const amount = tierDiscountAmount(tier, discountBase, policy);
    if (amount <= 0) continue;
    if (!best || compareCandidates({ tier, amount }, best) < 0) best = { tier, amount };
  }
  return best;
}

function compareCandidates(
  a: { tier: GroupDiscountTier; amount: number },
  b: { tier: GroupDiscountTier; amount: number },
): number {
  return (
    b.amount - a.amount ||
    b.tier.minParticipants - a.tier.minParticipants ||
    b.tier.minSubtotal - a.tier.minSubtotal ||
    a.tier.id.localeCompare(b.tier.id)
  );
}

export function findNextTier(
  tiers: GroupDiscountTier[],
  participantCount: number,
  subtotal: number,
  currentAmount: number,
  policy: GroupPromoPolicy,
  now: Date,
  hostRewardDiscount = 0,
): NextTierHint | null {
  let best: (NextTierHint & { potential: number }) | null = null;
  for (const tier of tiers) {
    if (!tier.isEnabled || !isWithinWindow(tier, now)) continue;
    const missingParticipants = Math.max(0, tier.minParticipants - participantCount);
    const missingSubtotal = Math.max(0, tier.minSubtotal - subtotal);
    if (missingParticipants === 0 && missingSubtotal === 0) continue;
    const potential = tierDiscountAmount(
      tier,
      Math.max(subtotal, tier.minSubtotal) - hostRewardDiscount,
      policy,
    );
    if (potential <= currentAmount) continue;
    const candidate = {
      tierId: tier.id,
      discountType: tier.discountType,
      discountValue: tier.discountValue,
      missingParticipants,
      missingSubtotal,
      potential,
    };
    if (
      !best ||
      candidate.missingParticipants < best.missingParticipants ||
      (candidate.missingParticipants === best.missingParticipants &&
        (candidate.missingSubtotal < best.missingSubtotal ||
          (candidate.missingSubtotal === best.missingSubtotal &&
            candidate.potential > best.potential)))
    ) {
      best = candidate;
    }
  }
  if (!best) return null;
  return {
    tierId: best.tierId,
    discountType: best.discountType,
    discountValue: best.discountValue,
    missingParticipants: best.missingParticipants,
    missingSubtotal: best.missingSubtotal,
  };
}

/**
 * Phân bổ `total` theo tỷ lệ `weights` bằng phương pháp phần dư lớn nhất:
 * tổng các phần luôn đúng bằng `total`; phần dư 1đ được cấp theo phần lẻ lớn nhất,
 * hoà thì theo thứ tự đầu vào (đã sắp xếp ổn định bởi caller).
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - shares.reduce((s, x) => s + x, 0);
  const order = weights
    .map((w, i) => ({ i, frac: (total * w) % sum }))
    .filter((x) => weights[x.i] > 0)
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0 && order.length > 0; k = (k + 1) % order.length) {
    shares[order[k].i] += 1;
    remainder -= 1;
  }
  return shares;
}

export function evaluateHostReward(
  cfg: GroupHostRewardConfig,
  participantCount: number,
  subtotal: number,
  now: Date,
  opts: { candidates?: HostRewardCandidate[]; limitReached?: boolean; hostSubtotal?: number } = {},
): HostRewardEvaluation {
  const enabled = cfg.isEnabled && isWithinWindow(cfg, now);
  const missingParticipants = Math.max(0, cfg.minParticipants - participantCount);
  const missingSubtotal = Math.max(0, cfg.minSubtotal - subtotal);
  const eligible = enabled && missingParticipants === 0 && missingSubtotal === 0;
  const limitReached = enabled && !!opts.limitReached;

  // Đúng 1 ly: chọn ly hợp lệ đắt nhất trong phần món của host (có lợi nhất cho host).
  let best: HostRewardCandidate | null = null;
  if (eligible && !limitReached) {
    for (const c of opts.candidates ?? []) {
      if (c.standardUnitPrice <= 0) continue;
      if (!best || c.standardUnitPrice > best.standardUnitPrice) best = c;
    }
  }
  const amount = best
    ? Math.max(0, Math.min(Math.round(best.standardUnitPrice), opts.hostSubtotal ?? Infinity))
    : 0;

  return {
    enabled,
    eligible,
    minParticipants: cfg.minParticipants,
    minSubtotal: cfg.minSubtotal,
    missingParticipants,
    missingSubtotal,
    maxRetailPrice: cfg.maxRetailPrice,
    limitReached,
    applied: amount > 0,
    amount,
    itemId: amount > 0 ? best!.itemId : null,
    productId: amount > 0 ? best!.productId : null,
  };
}

function toAppliedTier(t: GroupDiscountTier): AppliedTier {
  return {
    id: t.id,
    label: t.label,
    discountType: t.discountType,
    discountValue: t.discountValue,
    minParticipants: t.minParticipants,
    minSubtotal: t.minSubtotal,
  };
}

/**
 * Chia sẻ → phân bổ theo tỷ lệ tiền món (sau ly thưởng) của từng người.
 * Không chia sẻ → cả khoản giảm nằm ở phần host: host trả đơn đã giảm, thành viên
 * hoàn lại host đúng giá món của mình.
 */
export function allocateGroupDiscount(
  rows: Array<{ isHost: boolean; itemsSubtotal: number; hostRewardShare: number }>,
  groupDiscount: number,
  shared: boolean,
): number[] {
  const hostIdx = rows.findIndex((r) => r.isHost);
  if (!shared && hostIdx >= 0) {
    return rows.map((_, i) => (i === hostIdx ? groupDiscount : 0));
  }
  return allocateProportionally(
    groupDiscount,
    rows.map((r) => Math.max(0, r.itemsSubtotal - r.hostRewardShare)),
  );
}

/**
 * Áp lại chế độ chia sẻ lên bảng giá đã chốt: tổng tiền đơn không đổi, chỉ đổi cách
 * chia giữa host và thành viên — host có thể bật/tắt cả sau khi đặt đơn.
 * Đồng thời bù các trường mà snapshot cũ chưa có.
 */
export function applyDiscountSharing(pricing: GroupPricing, shared: boolean): GroupPricing {
  const rows = pricing.participants.map((r) => ({ ...r, hostRewardShare: r.hostRewardShare ?? 0 }));
  const shares = allocateGroupDiscount(rows, pricing.groupDiscount, shared);
  return {
    ...pricing,
    hostRewardDiscount: pricing.hostRewardDiscount ?? 0,
    discountShared: shared,
    hostReward: {
      ...pricing.hostReward,
      limitReached: pricing.hostReward.limitReached ?? false,
      applied: pricing.hostReward.applied ?? false,
      amount: pricing.hostReward.amount ?? 0,
      itemId: pricing.hostReward.itemId ?? null,
      productId: pricing.hostReward.productId ?? null,
    },
    participants: rows.map((r, i) => ({
      ...r,
      groupDiscountShare: shares[i],
      contribution: r.itemsSubtotal - r.hostRewardShare - shares[i] + r.shippingShare,
    })),
  };
}

/**
 * Nguồn sự thật duy nhất cho giá đơn nhóm. Mọi tiền là VND nguyên.
 * Ship không nằm trong cơ sở giảm giá; đơn nhóm không dùng/không tích điểm UjCha.
 * Ly thưởng host trừ trước, giảm giá nhóm tính trên phần còn lại để không giảm chồng.
 */
export function computeGroupPricing(input: {
  participants: PricingParticipantInput[];
  config: GroupPromoConfig;
  shippingFee: number;
  shippingFeeMode: string;
  now: Date;
  /** Chế độ chia: split luôn chia sẻ (mỗi người tự trả phần mình). */
  shareDiscount?: boolean;
  hostRewardCandidates?: HostRewardCandidate[];
  hostRewardLimitReached?: boolean;
  /**
   * Đơn nhóm cũ đã đặt trước khi có pricingSnapshot: dùng đúng số giảm đã ghi trên Order
   * để phân bổ, không tính lại theo cấu hình hiện hành.
   */
  fixedGroupDiscount?: number;
}): GroupPricing {
  const { config, now } = input;
  const shared = input.shareDiscount ?? true;
  const shippingFee = Math.max(0, Math.round(input.shippingFee));
  const participants = [...input.participants]
    .map((p) => ({ ...p, subtotal: Math.max(0, Math.round(p.subtotal)) }))
    .sort(
      (a, b) =>
        Date.parse(a.joinedAt) - Date.parse(b.joinedAt) || a.id.localeCompare(b.id),
    );

  const withItems = participants.filter((p) => p.subtotal > 0);
  const eligibleIds = new Set(
    withItems
      .filter((p) => p.subtotal >= Math.max(1, config.policy.minParticipantSubtotal))
      .map((p) => p.id),
  );
  const eligibleParticipantCount = eligibleIds.size;
  const itemsSubtotal = withItems.reduce((s, p) => s + p.subtotal, 0);
  const isFixed = input.fixedGroupDiscount !== undefined;
  const host = participants.find((p) => p.isHost);

  const hostReward = evaluateHostReward(
    config.hostReward,
    eligibleParticipantCount,
    itemsSubtotal,
    now,
    isFixed
      ? {}
      : {
          candidates: input.hostRewardCandidates,
          limitReached: input.hostRewardLimitReached,
          hostSubtotal: host?.subtotal ?? 0,
        },
  );
  const hostRewardDiscount = hostReward.amount;
  const discountBase = itemsSubtotal - hostRewardDiscount;

  const selected = selectTier(
    config.tiers,
    eligibleParticipantCount,
    itemsSubtotal,
    config.policy,
    now,
    discountBase,
  );
  const groupDiscount = isFixed
    ? Math.min(itemsSubtotal, Math.max(0, Math.round(input.fixedGroupDiscount!)))
    : (selected?.amount ?? 0);

  const shippingShares = participants.map(() => 0);
  if (shippingFee > 0 && participants.length > 0) {
    const hostIdx = participants.findIndex((p) => p.isHost);
    const payers = participants
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.subtotal > 0);
    if (input.shippingFeeMode === 'host_pays' || payers.length === 0) {
      shippingShares[hostIdx >= 0 ? hostIdx : 0] = shippingFee;
    } else {
      const each = Math.floor(shippingFee / payers.length);
      for (const { i } of payers) shippingShares[i] = each;
      const rest = shippingFee - each * payers.length;
      const hostPays = payers.some(({ i }) => i === hostIdx);
      shippingShares[hostPays ? hostIdx : payers[0].i] += rest;
    }
  }

  const base = participants.map((p, i) => ({
    participantId: p.id,
    isHost: p.isHost,
    isEligible: eligibleIds.has(p.id),
    itemsSubtotal: p.subtotal,
    hostRewardShare: p.isHost ? hostRewardDiscount : 0,
    groupDiscountShare: 0,
    shippingShare: shippingShares[i],
    contribution: 0,
  }));

  return applyDiscountSharing(
    {
      eligibleParticipantCount,
      itemsSubtotal,
      groupDiscount,
      hostRewardDiscount,
      discountShared: shared,
      shippingFee,
      finalAmount: itemsSubtotal - hostRewardDiscount - groupDiscount + shippingFee,
      appliedTier: selected && !isFixed ? toAppliedTier(selected.tier) : null,
      nextTier: isFixed
        ? null
        : findNextTier(
            config.tiers,
            eligibleParticipantCount,
            itemsSubtotal,
            groupDiscount,
            config.policy,
            now,
            hostRewardDiscount,
          ),
      hostReward,
      participants: base satisfies ParticipantPricing[],
    },
    shared,
  );
}
