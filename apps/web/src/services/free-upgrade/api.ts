import { api } from "@/config/server";

export type FreeUpgradePromo = {
  id: string;
  name: string;
  freeUpsize: boolean;
  freeTopping: boolean;
  maxDrinkPrice: number;
  maxUpsizeValue: number;
  maxToppingValue: number;
  maxCupsPerOrder: number;
  channels: string[];
  allowBoth: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export async function fetchActiveFreeUpgrades(): Promise<FreeUpgradePromo[]> {
    const { data } = await api.get<FreeUpgradePromo[]>("/free-upgrades/active");
    return data;
}