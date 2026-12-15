import type { Metadata } from "next";
import { ShoppingBag } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LegalPage } from "@/components/legal/legal-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({ title: t("buying_guide"), description: t("bg_intro"), path: "/buying-guide" });
}

export const revalidate = false;

export default async function BuyingGuidePage() {
  const t = await getTranslations();
  const sections = [
    { id: "dat-hang", title: t("bg1_title"), content: [
      { subtitle: t("bg1_b1_sub"), body: t("bg1_b1_body") },
      { subtitle: t("bg1_b2_sub"), body: t("bg1_b2_body") },
      { subtitle: t("bg1_b3_sub"), body: t("bg1_b3_body") },
      { subtitle: t("bg1_b4_sub"), body: t("bg1_b4_body") },
    ]},
    { id: "hinh-thuc-khac", title: t("bg2_title"), content: [
      { subtitle: t("bg2_b1_sub"), body: t("bg2_b1_body") },
      { subtitle: t("bg2_b2_sub"), body: t("bg2_b2_body") },
      { subtitle: t("bg2_b3_sub"), body: t("bg2_b3_body") },
    ]},
    { id: "nhan-hang", title: t("bg3_title"), content: [
      { subtitle: t("bg3_b1_sub"), body: t("bg3_b1_body") },
      { subtitle: t("bg3_b2_sub"), body: t("bg3_b2_body", LEGAL_INFO) },
    ]},
  ];
  return (
    <LegalPage icon={ShoppingBag} title={t("buying_guide")} updated={t("policy_updated")} intro={t("bg_intro")} sections={sections} currentHref="/buying-guide" />
  );
}