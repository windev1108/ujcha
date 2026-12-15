import type { Metadata } from "next";
import { RotateCcw } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LegalPage } from "@/components/legal/legal-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({ title: t("return_policy"), description: t("rp_intro"), path: "/return-policy" });
}

export const revalidate = false;

export default async function ReturnPolicyPage() {
  const t = await getTranslations();
  const sections = [
    { id: "nguyen-tac", title: t("rp1_title"), content: [
      { subtitle: t("rp1_b1_sub"), body: t("rp1_b1_body") },
    ]},
    { id: "duoc-doi-tra", title: t("rp2_title"), content: [
      { subtitle: t("rp2_b1_sub"), body: t("rp2_b1_body") },
      { subtitle: t("rp2_b2_sub"), body: t("rp2_b2_body") },
      { subtitle: t("rp2_b3_sub"), body: t("rp2_b3_body") },
    ]},
    { id: "khong-ap-dung", title: t("rp3_title"), content: [
      { subtitle: t("rp3_b1_sub"), body: t("rp3_b1_body") },
    ]},
    { id: "quy-trinh", title: t("rp4_title"), content: [
      { subtitle: t("rp4_b1_sub"), body: t("rp4_b1_body", LEGAL_INFO) },
      { subtitle: t("rp4_b2_sub"), body: t("rp4_b2_body") },
    ]},
    { id: "hoan-tien", title: t("rp5_title"), content: [
      { subtitle: t("rp5_b1_sub"), body: t("rp5_b1_body") },
      { subtitle: t("rp5_b2_sub"), body: t("rp5_b2_body") },
    ]},
    { id: "huy-don", title: t("rp6_title"), content: [
      { subtitle: t("rp6_b1_sub"), body: t("rp6_b1_body") },
    ]},
  ];
  return (
    <LegalPage icon={RotateCcw} title={t("return_policy")} updated={t("policy_updated")} intro={t("rp_intro")} sections={sections} currentHref="/return-policy" />
  );
}