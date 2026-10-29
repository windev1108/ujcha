"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * Admin chưa có hạ tầng i18n chung — trang cấu hình đơn nhóm dùng từ điển vi/en riêng,
 * ngôn ngữ lưu theo trình duyệt của người xem.
 */

export type AdminLocale = "vi" | "en";

const vi = {
  lang_toggle: "EN",
  tab_list: "Danh sách đơn nhóm",
  tab_config: "Cấu hình",
  page_desc: "Theo dõi đơn nhóm, cấu hình bậc giảm giá và ly thưởng miễn phí cho chủ nhóm.",

  section_general: "Cài đặt chung",
  enable_title: "Bật chức năng đặt đơn nhóm",
  enable_desc: "Tắt sẽ không cho phép tạo đơn nhóm mới và tạm dừng mọi ưu đãi nhóm.",
  expiry_title: "Thời gian hết hạn",
  expiry_desc: "Đơn nhóm chưa chốt sẽ tự xóa sau khoảng thời gian này. Tối thiểu 5 phút.",
  minutes: "phút",
  hours: "{n} giờ",
  limit_title: "Giới hạn số người tham gia",
  limit_desc: "Khi đủ số người, thành viên mới không thể tham gia. 0 = không giới hạn.",
  people: "người",
  unlimited: "(không giới hạn)",

  section_tiers: "Bậc giảm giá nhóm",
  tiers_desc: "Nhóm đạt cả số người và tổng tiền món tối thiểu sẽ được giảm. Nhiều bậc cùng đạt → chọn bậc giảm nhiều tiền nhất. Phần giảm được chia cho thành viên theo tiền món của từng người.",
  add_tier: "Thêm bậc",
  add_first_tier: "Thêm bậc đầu tiên",
  no_tiers: "Chưa có bậc giảm giá nào",
  tier_label: "Tên bậc (tuỳ chọn)",
  tier_label_ph: "VD: Nhóm vừa",
  tier_min_people: "Số người tối thiểu",
  tier_min_subtotal: "Tổng tiền món tối thiểu (đ)",
  tier_type: "Loại giảm",
  type_percent: "Phần trăm",
  type_fixed: "Số tiền cố định",
  tier_value_percent: "Phần trăm giảm (%)",
  tier_value_fixed: "Số tiền giảm (đ)",
  tier_cap: "Giảm tối đa (đ, 0 = không giới hạn)",
  tier_enabled: "Đang bật",
  starts_at: "Bắt đầu (tuỳ chọn)",
  ends_at: "Kết thúc (tuỳ chọn)",
  remove_tier_title: "Xóa bậc giảm giá?",
  remove_tier_desc: "Bậc này sẽ bị xóa khi bạn lưu cấu hình. Nhóm đang mở vẫn giữ ưu đãi đã chốt lúc tạo nhóm.",
  remove: "Xóa",
  cancel: "Hủy",
  preview_title: "Xem trước bậc đang bật",
  preview_item: "{people}+ người",
  preview_item_amount: "{people}+ người · từ {amount}",

  section_reward: "Ly miễn phí cho chủ nhóm",
  reward_desc: "Khi nhóm đạt điều kiện, chủ nhóm chọn 1 đồ uống trong danh sách bên dưới và ly đó được tính 0đ ngay trong đơn nhóm. Upsize/topping chủ nhóm trả phần chênh. Không cấp điểm UjCha.",
  reward_enable: "Bật thưởng ly miễn phí",
  reward_min_people: "Số người hợp lệ tối thiểu",
  reward_min_subtotal: "Tổng tiền món tối thiểu (đ)",
  reward_max_price: "Giá niêm yết tối đa của ly (đ, 0 = không giới hạn)",
  reward_limit: "Tối đa ly thưởng / chủ nhóm / 30 ngày (0 = không giới hạn)",
  reward_milestone: "Áp dụng ngay lúc đặt đơn (giá trị = giá 1 ly size tiêu chuẩn). Đơn bị hủy sẽ không tính vào giới hạn 30 ngày.",
  reward_categories: "Danh mục đồ uống được đổi",
  reward_products: "Sản phẩm được đổi (thêm ngoài danh mục)",
  reward_search_products: "Tìm sản phẩm...",
  reward_selected: "Đã chọn {n}",
  reward_need_eligible: "Cần chọn ít nhất một danh mục hoặc sản phẩm khi bật thưởng.",

  section_policy: "Chính sách & giới hạn",
  policy_desc: "Áp dụng cho mọi bậc giảm giá. Phí ship luôn nằm ngoài cơ sở tính giảm; đơn nhóm không dùng và không tích điểm UjCha.",
  policy_min_member: "Tiền món tối thiểu để một thành viên được tính là hợp lệ (đ)",
  policy_cap_amount: "Trần giảm giá nhóm (đ, 0 = không giới hạn)",
  policy_cap_percent: "Trần giảm giá theo % tổng tiền món (0 = không giới hạn)",

  snapshot_note: "Thay đổi chỉ áp dụng cho nhóm tạo mới. Nhóm đang mở và đơn đã đặt giữ nguyên ưu đãi đã chốt.",
  save: "Lưu cấu hình",
  saving: "Đang lưu...",
  saved: "Đã lưu cấu hình thành công.",
  load_error: "Không tải được cấu hình.",
  retry: "Thử lại",
  generic_error: "Có lỗi xảy ra.",

  revoke: "Thu hồi",
  revoke_title: "Thu hồi ly thưởng?",
  revoke_desc: "Chủ nhóm sẽ không thể đổi ly thưởng {code} nữa. Thao tác không thể hoàn tác.",
  revoke_reason_default: "Thu hồi bởi admin",
  status_issued: "Chưa dùng",
  status_redeemed: "Đã dùng",
  status_revoked: "Đã thu hồi",
  status_expired: "Hết hạn",
};

type Dict = Record<keyof typeof vi, string>;

const en: Dict = {
  lang_toggle: "VI",
  tab_list: "Group orders",
  tab_config: "Settings",
  page_desc: "Monitor group orders, configure discount tiers and the host free-drink reward.",

  section_general: "General",
  enable_title: "Enable group ordering",
  enable_desc: "When off, no new group orders can be created and all group promotions are paused.",
  expiry_title: "Expiry time",
  expiry_desc: "Group orders that are not placed are removed after this time. Minimum 5 minutes.",
  minutes: "minutes",
  hours: "{n} hours",
  limit_title: "Participant limit",
  limit_desc: "Once reached, no new members can join. 0 = unlimited.",
  people: "people",
  unlimited: "(unlimited)",

  section_tiers: "Group discount tiers",
  tiers_desc: "A group that meets both the participant count and the minimum item subtotal gets the discount. If several tiers qualify, the one with the largest amount wins. The discount is allocated to members in proportion to their items.",
  add_tier: "Add tier",
  add_first_tier: "Add the first tier",
  no_tiers: "No discount tiers yet",
  tier_label: "Tier name (optional)",
  tier_label_ph: "e.g. Medium group",
  tier_min_people: "Minimum participants",
  tier_min_subtotal: "Minimum item subtotal (VND)",
  tier_type: "Discount type",
  type_percent: "Percentage",
  type_fixed: "Fixed amount",
  tier_value_percent: "Discount (%)",
  tier_value_fixed: "Discount amount (VND)",
  tier_cap: "Maximum discount (VND, 0 = unlimited)",
  tier_enabled: "Enabled",
  starts_at: "Starts (optional)",
  ends_at: "Ends (optional)",
  remove_tier_title: "Remove discount tier?",
  remove_tier_desc: "This tier is removed when you save. Open groups keep the discount locked in when they were created.",
  remove: "Remove",
  cancel: "Cancel",
  preview_title: "Preview of enabled tiers",
  preview_item: "{people}+ people",
  preview_item_amount: "{people}+ people · from {amount}",

  section_reward: "Host free drink",
  reward_desc: "Once the group qualifies, the host picks one drink from the list below and it is free right in the group order. Upsizes/toppings cost the difference. No UjCha Points are issued.",
  reward_enable: "Enable the free-drink reward",
  reward_min_people: "Minimum eligible participants",
  reward_min_subtotal: "Minimum item subtotal (VND)",
  reward_max_price: "Maximum drink list price (VND, 0 = unlimited)",
  reward_limit: "Max rewards per host per 30 days (0 = unlimited)",
  reward_milestone: "Applied when the order is placed (value = one standard-size drink). Cancelled orders don't count toward the 30-day limit.",
  reward_categories: "Eligible drink categories",
  reward_products: "Eligible products (in addition to categories)",
  reward_search_products: "Search products...",
  reward_selected: "{n} selected",
  reward_need_eligible: "Select at least one category or product when the reward is enabled.",

  section_policy: "Policy & limits",
  policy_desc: "Applies to every tier. Shipping is always excluded from the discount base; group orders never use or earn UjCha Points.",
  policy_min_member: "Minimum item subtotal for a member to count as eligible (VND)",
  policy_cap_amount: "Group discount cap (VND, 0 = unlimited)",
  policy_cap_percent: "Group discount cap as % of item subtotal (0 = unlimited)",

  snapshot_note: "Changes apply to newly created groups only. Open groups and placed orders keep the promotion they locked in.",
  save: "Save settings",
  saving: "Saving...",
  saved: "Settings saved.",
  load_error: "Couldn't load settings.",
  retry: "Retry",
  generic_error: "Something went wrong.",

  revoke: "Revoke",
  revoke_title: "Revoke this reward?",
  revoke_desc: "The host will no longer be able to redeem reward {code}. This cannot be undone.",
  revoke_reason_default: "Revoked by admin",
  status_issued: "Available",
  status_redeemed: "Redeemed",
  status_revoked: "Revoked",
  status_expired: "Expired",
};

/** Bản tiếng Anh cho mã lỗi backend; tiếng Việt dùng thẳng message của backend (đã chi tiết). */
const EN_ERRORS: Record<string, string> = {
  GROUP_TIER_TOO_MANY: "Too many discount tiers.",
  GROUP_TIER_INVALID_TYPE: "Invalid discount type.",
  GROUP_TIER_INVALID_VALUE: "Invalid discount value.",
  GROUP_TIER_INVALID_PARTICIPANTS: "Minimum participants must be a whole number of at least 2.",
  GROUP_TIER_INVALID_SUBTOTAL: "Minimum subtotal must be a non-negative whole number.",
  GROUP_TIER_INVALID_CAP: "Maximum discount must be a non-negative whole number.",
  GROUP_TIER_INVALID_PERCENT: "Percentage must be greater than 0 and at most 100.",
  GROUP_TIER_INVALID_FIXED: "Fixed discount must be a positive whole number.",
  GROUP_TIER_INVALID_WINDOW: "A tier's start date must be before its end date.",
  GROUP_TIER_DUPLICATE_ID: "Duplicate tier id.",
  GROUP_TIER_CONFLICT: "Two enabled tiers have the same thresholds in overlapping periods.",
  GROUP_REWARD_INVALID_PARTICIPANTS: "Reward minimum participants must be at least 2.",
  GROUP_REWARD_INVALID_SUBTOTAL: "Reward minimum subtotal is invalid.",
  GROUP_REWARD_INVALID_PRICE: "Maximum drink price is invalid.",
  GROUP_REWARD_INVALID_VALID_DAYS: "Validity must be between 0 and 365 days.",
  GROUP_REWARD_INVALID_LIMIT: "Reward limit must be between 0 and 100.",
  GROUP_REWARD_INVALID_WINDOW: "The reward start date must be before its end date.",
  GROUP_REWARD_NO_ELIGIBLE_PRODUCTS: "Select at least one eligible category or product.",
  GROUP_POLICY_INVALID_MIN_SUBTOTAL: "Minimum member subtotal is invalid.",
  GROUP_POLICY_INVALID_CAP: "Discount cap is invalid.",
  GROUP_POLICY_INVALID_PERCENT: "Percentage cap must be between 0 and 100.",
};

const STORAGE_KEY = "ujcha-admin-group-promo-locale";
const EVENT = "ujcha-admin-locale-change";

let memoryLocale: AdminLocale = "vi";

function readLocale(): AdminLocale {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === "en" || v === "vi" ? v : memoryLocale;
  } catch {
    return memoryLocale;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export type GroupPromoT = (key: keyof typeof vi, params?: Record<string, string | number>) => string;

export function useGroupPromoText() {
  const locale = useSyncExternalStore(subscribe, readLocale, () => "vi" as AdminLocale);

  const t = useCallback<GroupPromoT>(
    (key, params) => {
      const s = (locale === "en" ? en : vi)[key];
      return params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s;
    },
    [locale],
  );

  const toggleLocale = useCallback(() => {
    memoryLocale = locale === "en" ? "vi" : "en";
    try {
      window.localStorage.setItem(STORAGE_KEY, memoryLocale);
    } catch {
      /* storage bị chặn — vẫn đổi trong phiên qua memoryLocale */
    }
    window.dispatchEvent(new Event(EVENT));
  }, [locale]);

  const errorText = useCallback(
    (code: string | undefined, backendMessage: string | undefined) => {
      if (locale === "en" && code && EN_ERRORS[code]) return EN_ERRORS[code];
      return backendMessage || t("generic_error");
    },
    [locale, t],
  );

  return { t, locale, toggleLocale, errorText };
}

export function fmtVnd(n: number) {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";
}
