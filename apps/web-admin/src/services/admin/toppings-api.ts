import { api } from "@/config/server";

import type { AdminTopping } from "./types";

export async function fetchAdminToppings(): Promise<AdminTopping[]> {
  const { data } = await api.get<AdminTopping[]>("/admin/toppings");
  return data;
}

export async function setAdminToppingOutOfStock(
  name: string,
  isOutOfStock: boolean,
): Promise<{ nameKey: string; isOutOfStock: boolean }> {
  const { data } = await api.post<{ nameKey: string; isOutOfStock: boolean }>(
    "/admin/toppings/out-of-stock",
    { name, isOutOfStock },
  );
  return data;
}

export async function setAdminToppingRecipe(
  name: string,
  items: { ingredientId: string; quantity: number }[],
) {
  const { data } = await api.put("/admin/toppings/recipe", { name, items });
  return data;
}
export async function renameAdminTopping(
  name: string,
  newName: string,
): Promise<{ nameKey: string; name: string; updatedProducts: number }> {
  const { data } = await api.patch<{ nameKey: string; name: string; updatedProducts: number }>(
    "/admin/toppings/rename",
    { name, newName },
  );
  return data;
}

/** Gỡ topping (theo tên) khỏi mọi sản phẩm + xoá định lượng & trạng thái hết hàng global. */
export async function deleteGlobalTopping(
  name: string,
): Promise<{ nameKey: string; updatedProducts: number }> {
  const { data } = await api.delete<{ nameKey: string; updatedProducts: number }>(
    "/admin/toppings",
    { data: { name } },
  );
  return data;
}

/** Gán ảnh (null = gỡ) cho topping trên mọi sản phẩm có topping trùng tên. */
export async function setAdminToppingImage(
  name: string,
  imageUrl: string | null,
): Promise<{ nameKey: string; imageUrl: string | null; updatedProducts: number }> {
  const { data } = await api.patch<{ nameKey: string; imageUrl: string | null; updatedProducts: number }>(
    "/admin/toppings/image",
    { name, imageUrl },
  );
  return data;
}
