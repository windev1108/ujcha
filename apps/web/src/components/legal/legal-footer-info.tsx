'use client';
import Link from "next/link";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LEGAL_LINKS } from "@/lib/legal-links";
import { useTranslations } from "next-intl";

export function LegalFooterInfo() {
  const t = useTranslations();
  return (
    <div className="border-t border-black/6 pt-8">
      <div className="grid gap-8 md:grid-cols-2">
        <div>
          <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] ">{t("footer_owner_title")}</p>
          <ul className="space-y-2 text-xs text-foreground/65">
            {/* <li className="font-semibold text-foreground/80">{LEGAL_INFO.owner}</li> */}
            {/* <li>{t("legal_entity_tax")}: {LEGAL_INFO.taxId}</li> */}
            {/* <li>{t("legal_entity_license")}: {LEGAL_INFO.license}</li> */}
            {/* <li>{t("legal_entity_representative")}: {LEGAL_INFO.representative}</li> */}
            {/* <li>{t("legal_entity_address")}: {LEGAL_INFO.address}</li> */}
            <li>{t("legal_entity_hotline")}: <a href={`tel:...`} className="transition-colors hover:text-kun-primary">{LEGAL_INFO.hotline}</a> ({LEGAL_INFO.hours})</li>
            <li>{t("legal_entity_email")}: <a href={`mailto:${LEGAL_INFO.email}`} className="transition-colors hover:text-kun-primary">{LEGAL_INFO.email}</a></li>
            <li>{t("legal_entity_domain")}: {LEGAL_INFO.domain}</li>
          </ul>
        </div>
        <div>
          <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em]">{t("footer_policies_title")}</p>
          <ul className="space-y-2 text-xs text-foreground/65">
            {LEGAL_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="transition-colors hover:text-kun-primary hover:underline">{t(l.key)}</Link>
              </li>
            ))}
          </ul>
          {LEGAL_INFO.bctUrl && (
            <a href={LEGAL_INFO.bctUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/da-thong-bao-bct.png" alt={t("footer_bct_alt")} className="h-12 w-auto" />
            </a>
          )}
        </div>
      </div>
      <p className="mt-6 text-[11px] text-muted/80">{t("footer_copyright", { year: new Date().getFullYear(), owner: LEGAL_INFO.owner })}</p>
    </div>
  );
}