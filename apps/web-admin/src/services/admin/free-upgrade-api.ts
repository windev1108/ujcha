import { api } from "@/config/server";

export type FreeUpgradeType = "upsize" | "topping";
export type FreeUpgrade = {
  id: string;
  name: string;
  isActive: boolean;
  freeUpsize: boolean;
  freeTopping: boolean;
  maxDrinkPrice: string;
  maxUpsizeValue: string;
  maxToppingValue: string;
  maxCupsPerOrder: number;
  allowBoth: boolean;
  channels: string[];
  startsAt: string | null;
  endsAt: string | null;
};
export type FreeUpgradeBody = {
  name: string;
  isActive: boolean;
  freeUpsize: boolean;
  freeTopping: boolean;
  maxDrinkPrice: number;
  maxUpsizeValue: number;
  maxToppingValue: number;
  maxCupsPerOrder: number;
  allowBoth: boolean;
  channels: string[];
  startsAt: string | null;
  endsAt: string | null;
};

export const fetchFreeUpgrades = async () =>
  (await api.get<FreeUpgrade[]>("/admin/free-upgrades")).data;
export const createFreeUpgrade = async (b: FreeUpgradeBody) =>
  (await api.post<FreeUpgrade>("/admin/free-upgrades", b)).data;
export const updateFreeUpgrade = async (id: string, b: Partial<FreeUpgradeBody>) =>
  (await api.patch<FreeUpgrade>(`/admin/free-upgrades/${id}`, b)).data;
export const deleteFreeUpgrade = async (id: string) => {
  await api.delete(`/admin/free-upgrades/${id}`);
};