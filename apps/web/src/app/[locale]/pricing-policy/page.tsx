import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { LEGAL_INFO } from "@/lib/legal-info";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: t("pricing_policy"),
    description: t("pp_intro"),
    path: "/pricing-policy",
  });
}

export const revalidate = false;

export default async function PricingPolicyPage() {
  const t = await getTranslations();

  const SECTIONS = [
    {
      id: "dat-hang",
      title: t("pp1_title"),
      content: [
        { subtitle: t("pp1_b1_sub"), body: t("pp1_b1_body") },
        { subtitle: t("pp1_b2_sub"), body: t("pp1_b2_body") },
        { subtitle: t("pp1_b3_sub"), body: t("pp1_b3_body") },
        { subtitle: t("pp1_b4_sub"), body: t("pp1_b4_body") },
      ],
    },
    {
      id: "gia-ban",
      title: t("pp2_title"),
      content: [
        { subtitle: t("pp2_b1_sub"), body: t("pp2_b1_body") },
        { subtitle: t("pp2_b2_sub"), body: t("pp2_b2_body") },
        { subtitle: t("pp2_b3_sub"), body: t("pp2_b3_body") },
      ],
    },
    {
      id: "thanh-toan",
      title: t("pp3_title"),
      content: [
        { subtitle: t("pp3_b1_sub"), body: t("pp3_b1_body") },
        { subtitle: t("pp3_b2_sub"), body: t("pp3_b2_body") },
        // { subtitle: t("pp3_b3_sub"), body: t("pp3_b3_body") },
      ],
    },
    {
      id: "an-toan-vat",
      title: t("pp4_title"),
      content: [
        { subtitle: t("pp4_b1_sub"), body: t("pp4_b1_body") },
        { subtitle: t("pp4_b2_sub"), body: t("pp4_b2_body") },
      ],
    },
  ];

  const ENTITY = [
    { label: t("legal_entity_owner"), value: LEGAL_INFO.owner },
    { label: t("legal_entity_tax"), value: LEGAL_INFO.taxId },
    { label: t("legal_entity_address"), value: LEGAL_INFO.address },
    { label: t("legal_entity_hotline"), value: LEGAL_INFO.hotline },
    { label: t("legal_entity_email"), value: LEGAL_INFO.email },
    { label: t("legal_entity_platform"), value: LEGAL_INFO.platform },
  ];

  return (
    <div className="min-h-screen bg-surface-soft">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#1a3c34] via-[#1e4438] to-[#112a21] pb-20 pt-14 sm:pb-24 sm:pt-18">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-24 -top-24 size-64 rounded-full bg-white/[0.03] blur-3xl" />
          <div className="absolute -bottom-16 left-1/4 size-80 rounded-full bg-[#99d6b3]/[0.05] blur-3xl" />
          <div
            className="absolute inset-0 opacity-[0.015]"
            style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "40px 40px" }}
          />
        </div>
        <div className="relative container mx-auto max-w-[72rem] px-4 lg:px-8 text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/10">
            <ReceiptText className="size-7 text-white" />
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">{t("legal_eyebrow")}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">{t("pricing_policy")}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-white/55">{t("pp_updated")}</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0">
          <svg viewBox="0 0 1440 40" fill="none" className="w-full">
            <path d="M0 40 C360 0 1080 0 1440 40 L1440 40 L0 40Z" fill="rgb(247,247,247)" />
          </svg>
        </div>
      </section>

      {/* Content */}
      <div className="container mx-auto max-w-[72rem] px-4 pb-24 pt-6 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <aside className="w-full shrink-0 lg:sticky lg:top-20 lg:w-56">
            <div className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.07)]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("table_of_contents")}</p>
              <nav className="mt-3 flex flex-col gap-1">
                {SECTIONS.map((s) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground/60 transition-colors hover:bg-surface-soft hover:text-foreground"
                  >
                    {s.title}
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          <article className="min-w-0 flex-1 rounded-3xl border border-black/6 bg-white p-6 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.07)] sm:p-8 lg:p-10">
            <p className="mb-8 text-sm leading-relaxed text-foreground/65 border-l-2 border-kun-primary/40 pl-4">
              {t("pp_intro")}
            </p>

            {/* Legal entity */}
            {/* <div className="mb-10 rounded-2xl bg-surface-soft p-5">
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("legal_entity_title")}</p>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {ENTITY.map((row) => (
                  <div key={row.label}>
                    <dt className="text-xs text-foreground/50">{row.label}</dt>
                    <dd className="text-sm font-medium text-foreground">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div> */}

            <div className="space-y-10">
              {SECTIONS.map((section) => (
                <section key={section.id} id={section.id} className="scroll-mt-24">
                  <h2 className="mb-4 text-base font-bold tracking-tight text-foreground">{section.title}</h2>
                  <div className="space-y-4">
                    {section.content.map((block) => (
                      <div key={block.subtitle}>
                        <h3 className="mb-1 text-sm font-semibold text-foreground">{block.subtitle}</h3>
                        <p className="text-sm leading-relaxed text-foreground/65">{block.body}</p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}