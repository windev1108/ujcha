import type { ApiProduct } from "@/services/product/types";

const STORAGE_KEY = "ujcha_group_order_last";
/** Món quá lâu thì gợi ý không còn hợp khẩu vị/thực đơn. */
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export type RememberedTopping = {
  toppingId: string;
  name: string;
  price: number;
  nameTranslation?: Record<string, string>;
};

export type RememberedItem = {
  productId: string;
  productName: string;
  productNameTranslation?: Record<string, string> | null;
  imageUrl: string | null;
  quantity: number;
  selectedOptions: Record<string, string>;
  toppings: RememberedTopping[];
  note?: string;
};

export type GroupOrderMemory = {
  /** Chỉ lưu khi tham gia bằng tên khách — tài khoản đã có tên riêng. */
  name: string | null;
  items: RememberedItem[];
  savedAt: string;
};

/** Lưu trên máy (không gửi server) — khách không có tài khoản nên chỉ thiết bị mới nhớ được. */
export function loadGroupOrderMemory(): GroupOrderMemory | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GroupOrderMemory>;
    if (!Array.isArray(parsed.items) || typeof parsed.savedAt !== "string") return null;
    if (Date.now() - new Date(parsed.savedAt).getTime() > MAX_AGE_MS) return null;
    return {
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : null,
      items: parsed.items.filter(
        (i): i is RememberedItem =>
          !!i && typeof i.productId === "string" && typeof i.quantity === "number" && i.quantity > 0,
      ),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveGroupOrderMemory(memory: Omit<GroupOrderMemory, "savedAt">) {
  try {
    const prev = loadGroupOrderMemory();
    const next: GroupOrderMemory = {
      // Đăng nhập lần này thì giữ tên khách đã nhớ từ lần trước.
      name: memory.name ?? prev?.name ?? null,
      items: memory.items.length > 0 ? memory.items : prev?.items ?? [],
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Trình duyệt chặn storage — bỏ qua, chỉ mất phần gợi ý.
  }
}

/**
 * Lọc món nhớ được theo thực đơn hiện tại: bỏ món ngừng bán/hết hàng, tuỳ chọn hoặc topping
 * không còn — server từ chối cả lượt cập nhật nếu có một dòng không hợp lệ.
 */
export function reorderableItems(items: RememberedItem[], products: ApiProduct[]) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const ok: RememberedItem[] = [];
  const skipped: RememberedItem[] = [];
  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product || !product.isAvailable || product.isSoldOut) {
      skipped.push(item);
      continue;
    }
    const optionsValid = Object.entries(item.selectedOptions ?? {}).every(([group, label]) =>
      product.optionGroups.some((g) => g.name === group && g.values.some((v) => v.label === label)),
    );
    const activeToppings = new Set(product.toppings.filter((t) => t.isActive).map((t) => t.id));
    const toppingsValid = (item.toppings ?? []).every((t) => activeToppings.has(t.toppingId));
    if (!optionsValid || !toppingsValid) {
      skipped.push(item);
      continue;
    }
    ok.push(item);
  }
  return { ok, skipped };
}
