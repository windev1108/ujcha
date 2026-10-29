import { BadRequestException } from '@nestjs/common';
import { normalizeInlineOptionGroups } from '../../helper/utils';

function fail(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

export interface RewardEligibilityRules {
  eligibleProductIds: string[];
  eligibleCategoryIds: string[];
  /** 0 = không giới hạn. */
  maxRetailPrice: number;
}

export interface RewardProductCandidate {
  id: string;
  categoryId: string;
  isAvailable: boolean;
  isSoldOut: boolean;
  /** Giá niêm yết hiệu lực của size tiêu chuẩn (chưa giảm, chưa phụ phí). */
  retailPrice: number;
}

export function isRewardEligibleProduct(
  product: RewardProductCandidate,
  rules: RewardEligibilityRules,
): boolean {
  if (!product.isAvailable || product.isSoldOut) return false;
  const inList =
    rules.eligibleProductIds.includes(product.id) ||
    rules.eligibleCategoryIds.includes(product.categoryId);
  if (!inList) return false;
  if (product.retailPrice <= 0) return false;
  return rules.maxRetailPrice <= 0 || product.retailPrice <= rules.maxRetailPrice;
}

export interface StandardDrinkSelection {
  options: Record<string, string>;
  details: Array<{
    group: string;
    label: string;
    priceDelta: number;
    nameTranslation?: Record<string, string>;
  }>;
  /** Tổng phụ phí của cấu hình tiêu chuẩn (thường 0). */
  surcharge: number;
}

/**
 * Ly thưởng = cấu hình tiêu chuẩn: mỗi nhóm tuỳ chọn chỉ được chọn giá trị rẻ nhất
 * (ưu tiên giá trị mặc định). Chọn giá trị đắt hơn — vd. size lớn — bị coi là upsize.
 * Không dựa vào tên nhóm ("Size") nên không cần hardcode sản phẩm hay nhãn.
 */
export function resolveStandardDrinkOptions(
  optionGroupsJson: unknown,
  requested: Record<string, string> | undefined,
): StandardDrinkSelection {
  const groups = normalizeInlineOptionGroups(optionGroupsJson);
  const req = requested ?? {};
  const known = new Set(groups.map((g) => g.name));
  for (const key of Object.keys(req)) {
    if (!known.has(key)) {
      fail('GROUP_REWARD_OPTION_INVALID', `Tuỳ chọn «${key}» không tồn tại.`);
    }
  }

  const result: StandardDrinkSelection = { options: {}, details: [], surcharge: 0 };
  for (const g of groups) {
    const minDelta = Math.min(...g.values.map((v) => v.priceDelta));
    const standard =
      g.values.find((v) => v.isDefault && v.priceDelta === minDelta) ??
      g.values.find((v) => v.priceDelta === minDelta)!;
    const sel = req[g.name];
    let picked = standard;
    if (sel !== undefined && String(sel).trim() !== '') {
      const match = g.values.find((v) => v.label === String(sel).trim());
      if (!match) {
        fail('GROUP_REWARD_OPTION_INVALID', `Giá trị tuỳ chọn không hợp lệ cho «${g.name}».`);
      }
      if (match.priceDelta > minDelta) {
        fail(
          'GROUP_REWARD_UPSIZE_NOT_ALLOWED',
          'Ly thưởng chỉ áp dụng size tiêu chuẩn — không được upsize hoặc chọn tuỳ chọn tính thêm tiền.',
        );
      }
      picked = match;
    }
    result.options[g.name] = picked.label;
    result.details.push({
      group: g.name,
      label: picked.label,
      priceDelta: picked.priceDelta,
      ...(picked.nameTranslation ? { nameTranslation: picked.nameTranslation } : {}),
    });
    result.surcharge += picked.priceDelta;
  }
  return result;
}
