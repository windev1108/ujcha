// services/cart/use-cart-used-cups.ts
import { useMemo } from "react";
import { useCartQuery } from "@/services/cart/hooks";
import { useAuthStore } from "@/store/auth-store";
import { useCartStore } from "@/store/cart-store";
import { useFreeUpgradePreview } from "@/services/free-upgrade/hooks";

export function useCartUsedCups(enabled: boolean, excludeItemId?: string) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { data: serverCart } = useCartQuery();
  const localItems = useCartStore((s) => s.items);

  const items = useMemo(
    () => (!enabled ? [] : accessToken ? (serverCart?.items ?? []) : localItems),
    [enabled, accessToken, serverCart, localItems],
  );
  const freeUp = useFreeUpgradePreview(items);

  return useMemo(
    () =>
      items
        .filter((i) => i.id !== excludeItemId && (freeUp.perLine.get(i.id) ?? 0) > 0)
        .reduce((s, i) => s + i.quantity, 0),
    [items, freeUp, excludeItemId],
  );
}