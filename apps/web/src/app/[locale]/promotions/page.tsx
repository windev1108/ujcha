import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { PromotionsPageShell } from "./components/PromotionsPageShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: t("promotions"),
    description: "Chiến dịch tích điểm, ưu đãi giới hạn và các phần thưởng dành riêng cho khách hàng UjCha.",
    path: "/promotions",
  });
}

export default function PromotionsPage() {
  return <PromotionsPageShell />;
}
