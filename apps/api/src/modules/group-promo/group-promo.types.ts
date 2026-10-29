export type GroupDiscountType = 'percent' | 'fixed';

export interface GroupDiscountTier {
  id: string;
  label: string | null;
  minParticipants: number;
  /** Tổng tiền món (VND, không gồm ship) tối thiểu của cả nhóm. */
  minSubtotal: number;
  discountType: GroupDiscountType;
  /** percent: 0–100; fixed: số tiền VND. */
  discountValue: number;
  /** 0 = không giới hạn. */
  maxDiscountAmount: number;
  isEnabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
}

/**
 * Thưởng host: đúng 1 ly tiêu chuẩn (không topping, không upsize) — số lượng
 * cố định theo quy định kinh doanh nên không có trường cấu hình số ly.
 */
export interface GroupHostRewardConfig {
  isEnabled: boolean;
  minParticipants: number;
  minSubtotal: number;
  /** Giá niêm yết tối đa của ly được đổi (VND). 0 = không giới hạn. */
  maxRetailPrice: number;
  eligibleProductIds: string[];
  eligibleCategoryIds: string[];
  /** Số thưởng tối đa một host nhận trong 30 ngày gần nhất. 0 = không giới hạn. */
  maxRewardsPerHostPer30Days: number;
  startsAt: string | null;
  endsAt: string | null;
}

export interface GroupPromoPolicy {
  /** Thành viên chỉ được tính vào số người hợp lệ khi tiền món của họ ≥ ngưỡng này. */
  minParticipantSubtotal: number;
  /** Trần giảm giá nhóm (VND). 0 = không giới hạn. */
  maxDiscountAmount: number;
  /** Trần giảm giá nhóm theo % tổng tiền món. 0 = không giới hạn. */
  maxDiscountPercent: number;
}

export interface GroupPromoConfig {
  tiers: GroupDiscountTier[];
  hostReward: GroupHostRewardConfig;
  policy: GroupPromoPolicy;
}

export interface PricingParticipantInput {
  id: string;
  isHost: boolean;
  joinedAt: string;
  /** Tiền món của thành viên (VND nguyên). */
  subtotal: number;
}

/** Một món của host có thể làm ly thưởng (đã lọc danh sách + trần giá). */
export interface HostRewardCandidate {
  itemId: string;
  productId: string;
  /** Giá 1 ly ở cấu hình tiêu chuẩn (không upsize, không topping). */
  standardUnitPrice: number;
}

export interface ParticipantPricing {
  participantId: string;
  isHost: boolean;
  isEligible: boolean;
  itemsSubtotal: number;
  /** Chỉ host: giá trị ly thưởng trừ vào phần món của host. */
  hostRewardShare: number;
  groupDiscountShare: number;
  shippingShare: number;
  contribution: number;
}

export interface AppliedTier {
  id: string;
  label: string | null;
  discountType: GroupDiscountType;
  discountValue: number;
  minParticipants: number;
  minSubtotal: number;
}

export interface NextTierHint {
  tierId: string;
  discountType: GroupDiscountType;
  discountValue: number;
  missingParticipants: number;
  missingSubtotal: number;
}

export interface HostRewardEvaluation {
  enabled: boolean;
  eligible: boolean;
  minParticipants: number;
  minSubtotal: number;
  missingParticipants: number;
  missingSubtotal: number;
  maxRetailPrice: number;
  /** Số ly thưởng host đã nhận trong 30 ngày đã chạm giới hạn admin đặt. */
  limitReached: boolean;
  /** Đủ điều kiện và phần món của host có ly hợp lệ → ly đó được tính 0đ ngay trong đơn. */
  applied: boolean;
  /** Giá size tiêu chuẩn của ly thưởng — upsize/topping host vẫn trả. */
  amount: number;
  itemId: string | null;
  productId: string | null;
}

export interface GroupPricing {
  eligibleParticipantCount: number;
  itemsSubtotal: number;
  groupDiscount: number;
  hostRewardDiscount: number;
  /**
   * true: giảm giá nhóm chia theo tỷ lệ vào phần món từng thành viên.
   * false (chủ trả, chưa bật chia sẻ): toàn bộ giảm giá nằm ở phần host.
   */
  discountShared: boolean;
  shippingFee: number;
  finalAmount: number;
  appliedTier: AppliedTier | null;
  nextTier: NextTierHint | null;
  hostReward: HostRewardEvaluation;
  participants: ParticipantPricing[];
}
