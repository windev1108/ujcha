"use client";

import type { ApiCartItem } from "@/services/cart/types";
import { ProductQuickAddModal } from "@/components/product/ProductQuickAddModal";

type Props = {
  item: ApiCartItem | null;
  usedCups?: number
  onClose: () => void;
};

export function CartEditModal({ item, usedCups, onClose }: Props) {
  return (
    <ProductQuickAddModal
      product={item?.product}
      open={!!item}
      usedCups={usedCups}
      onClose={onClose}
      editItem={item}
    />
  );
}
