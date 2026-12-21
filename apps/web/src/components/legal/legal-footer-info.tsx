'use client';
import Link from "next/link";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LEGAL_LINKS } from "@/lib/legal-links";
import { useTranslations } from "next-intl";

export function LegalFooterInfo() {
  const t = useTranslations();
  return (
    <div>
      <div className="flex flex-col gap-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("footer_owner_title")}</p>
        <ul className="space-y-2 text-xs text-foreground/65">
          <li className="font-semibold text-foreground/80">{LEGAL_INFO.owner}</li>
          <li>{t("legal_entity_tax")}: {LEGAL_INFO.taxId}</li>
          <li>{t("legal_entity_license")}: {LEGAL_INFO.license}</li>
          {/* <li>{t("legal_entity_representative")}: {LEGAL_INFO.representative}</li> */}
          {/* <li>{t("legal_entity_address")}: {LEGAL_INFO.address}</li> */}
          {/* <li>{t("legal_entity_hotline")}: <a href={`tel:...`} className="transition-colors hover:text-kun-primary">{LEGAL_INFO.hotline}</a> ({LEGAL_INFO.hours})</li> */}
          <li>{t("legal_entity_email")}: <a href={`mailto:${LEGAL_INFO.email}`} className="transition-colors hover:text-kun-primary">{LEGAL_INFO.email}</a></li>
          {/* <li>{t("legal_entity_domain")}: {LEGAL_INFO.domain}</li> */}
          {/* <a href="https://online.gov.vn/nen-tang/bd40cf56-ab5c-4f10-9594-17ca93d6a2a8" target="_blank" title="Đã xác nhận với Bộ Công Thương"><img className="h-12" src="https://fileserver.online.gov.vn/uploads/Resources/iconxacnhan/DaThongBao.png" alt="Đã xác nhận"/></a> */}
        </ul>
      </div>
    </div>
  );
}