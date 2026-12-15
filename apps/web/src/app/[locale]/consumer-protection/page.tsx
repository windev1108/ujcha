import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LegalPage } from "@/components/legal/legal-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({ title: t("consumer_protection_policy"), description: t("cp_intro"), path: "/consumer-protection" });
}

export const revalidate = false;

export default async function ConsumerProtectionPage() {
  const t = await getTranslations();
  const sections = [
    { id: "cam-ket", title: t("cp1_title"), content: [
      { subtitle: t("cp1_b1_sub"), body: t("cp1_b1_body") },
      { subtitle: t("cp1_b2_sub"), body: t("cp1_b2_body") },
      { subtitle: t("cp1_b3_sub"), body: t("cp1_b3_body") },
    ]},
    { id: "quyen", title: t("cp2_title"), content: [
      { subtitle: t("cp2_b1_sub"), body: t("cp2_b1_body") },
      { subtitle: t("cp2_b2_sub"), body: t("cp2_b2_body") },
    ]},
    { id: "khieu-nai", title: t("cp3_title"), content: [
      { subtitle: t("cp3_b1_sub"), body: t("cp3_b1_body", LEGAL_INFO) },
      { subtitle: t("cp3_b2_sub"), body: t("cp3_b2_body") },
      { subtitle: t("cp3_b3_sub"), body: t("cp3_b3_body") },
    ]},
    { id: "tranh-chap", title: t("cp4_title"), content: [
      { subtitle: t("cp4_b1_sub"), body: t("cp4_b1_body") },
    ]},
    { id: "phan-anh", title: t("cp5_title"), content: [
      { subtitle: t("cp5_b1_sub"), body: t("cp5_b1_body", LEGAL_INFO) },
    ]},
  ];
  return (
    <LegalPage icon={ShieldCheck} title={t("consumer_protection_policy")} updated={t("policy_updated")} intro={t("cp_intro")} sections={sections} currentHref="/consumer-protection" />
  );
}