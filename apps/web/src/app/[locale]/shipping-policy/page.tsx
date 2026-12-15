import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LegalPage } from "@/components/legal/legal-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({ title: t("shipping_policy"), description: t("sp_intro"), path: "/shipping-policy" });
}

export const revalidate = false;

export default async function ShippingPolicyPage() {
  const t = await getTranslations();
  const sections = [
    { id: "pham-vi", title: t("sp1_title"), content: [
      { subtitle: t("sp1_b1_sub"), body: t("sp1_b1_body") },
      { subtitle: t("sp1_b2_sub"), body: t("sp1_b2_body") },
    ]},
    { id: "phi-giao-hang", title: t("sp2_title"), content: [
      { subtitle: t("sp2_b1_sub"), body: t("sp2_b1_body") },
      { subtitle: t("sp2_b2_sub"), body: t("sp2_b2_body") },
    ]},
    { id: "thoi-gian", title: t("sp3_title"), content: [
      { subtitle: t("sp3_b1_sub"), body: t("sp3_b1_body") },
      { subtitle: t("sp3_b2_sub"), body: t("sp3_b2_body") },
    ]},
    { id: "nhan-hang", title: t("sp4_title"), content: [
      { subtitle: t("sp4_b1_sub"), body: t("sp4_b1_body") },
      { subtitle: t("sp4_b2_sub"), body: t("sp4_b2_body") },
    ]},
    { id: "tai-quan", title: t("sp5_title"), content: [
      { subtitle: t("sp5_b1_sub"), body: t("sp5_b1_body") },
    ]},
    { id: "ho-tro", title: t("sp6_title"), content: [
      { subtitle: t("sp6_b1_sub"), body: t("sp6_b1_body", LEGAL_INFO) },
    ]},
  ];
  return (
    <LegalPage icon={Truck} title={t("shipping_policy")} updated={t("policy_updated")} intro={t("sp_intro")} sections={sections} currentHref="/shipping-policy" />
  );
}