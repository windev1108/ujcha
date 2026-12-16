import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LEGAL_LINKS } from "@/lib/legal-links";

export type LegalSection = {
  id: string;
  title: string;
  content: { subtitle?: string; body: string }[];
};

type Props = {
  icon: LucideIcon;
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
  currentHref: string;
  showEntity?: boolean;
};

export async function LegalPage({ icon: Icon, title, updated, intro, sections, currentHref, showEntity = true }: Props) {
  const t = await getTranslations();

  const entity = [
    { label: t("legal_entity_owner"), value: LEGAL_INFO.owner },
    { label: t("legal_entity_tax"), value: LEGAL_INFO.taxId },
    { label: t("legal_entity_representative"), value: LEGAL_INFO.representative },
    { label: t("legal_entity_address"), value: LEGAL_INFO.address },
    { label: t("legal_entity_hotline"), value: LEGAL_INFO.hotline },
    { label: t("legal_entity_email"), value: LEGAL_INFO.email },
    { label: t("legal_entity_platform"), value: LEGAL_INFO.platform },
  ];

  return (
    <div className="min-h-screen bg-surface-soft">
      <section className="relative overflow-hidden bg-gradient-to-br from-[#1a3c34] via-[#1e4438] to-[#112a21] pb-20 pt-14 sm:pb-24 sm:pt-18">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-24 -top-24 size-64 rounded-full bg-white/[0.03] blur-3xl" />
          <div className="absolute -bottom-16 left-1/4 size-80 rounded-full bg-[#99d6b3]/[0.05] blur-3xl" />
        </div>
        <div className="relative container mx-auto max-w-[72rem] px-4 lg:px-8 text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/10">
            <Icon className="size-7 text-white" />
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">{t("legal_eyebrow")}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-white/55">{updated}</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0">
          <svg viewBox="0 0 1440 40" fill="none" className="w-full">
            <path d="M0 40 C360 0 1080 0 1440 40 L1440 40 L0 40Z" fill="rgb(247,247,247)" />
          </svg>
        </div>
      </section>

      <div className="container mx-auto max-w-[72rem] px-4 pb-24 pt-6 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <aside className="w-full shrink-0 lg:sticky lg:top-20 lg:w-56">
            <div className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.07)]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("table_of_contents")}</p>
              <nav className="mt-3 flex flex-col gap-1">
                {sections.map((s) => (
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
            <p className="mb-8 border-l-2 border-kun-primary/40 pl-4 text-sm leading-relaxed text-foreground/65">{intro}</p>

            {/* {showEntity && (
              <div className="mb-10 rounded-2xl bg-surface-soft p-5">
                <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("legal_entity_title")}</p>
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {entity.map((row) => (
                    <div key={row.label}>
                      <dt className="text-xs text-foreground/50">{row.label}</dt>
                      <dd className="text-sm font-medium text-foreground">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )} */}

            <div className="space-y-10">
              {sections.map((section) => (
                <section key={section.id} id={section.id} className="scroll-mt-24">
                  <h2 className="mb-4 text-base font-bold tracking-tight text-foreground">{section.title}</h2>
                  <div className="space-y-4">
                    {section.content.map((block, i) => (
                      <div key={i}>
                        {block.subtitle && <h3 className="mb-1 text-sm font-semibold text-foreground">{block.subtitle}</h3>}
                        <p className="text-sm leading-relaxed text-foreground/65">{block.body}</p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <div className="mt-12 border-t border-black/6 pt-6">
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("other_policies")}</p>
              <div className="flex flex-wrap gap-2">
                {LEGAL_LINKS.filter((l) => l.href !== currentHref).map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    className="rounded-full bg-surface-soft px-3 py-1.5 text-xs font-medium text-foreground/70 transition-colors hover:text-foreground"
                  >
                    {t(l.key)}
                  </Link>
                ))}
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}