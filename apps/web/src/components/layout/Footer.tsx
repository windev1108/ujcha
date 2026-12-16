"use client";

import Link from "next/link";
import { MapPin, Clock, Phone, Mail, Globe, UserStar } from "lucide-react";
import { ROUTES } from "@/lib/routes";
import { usePublicStoreLocationQuery, usePublicDeliveryPlatformsQuery, useStoreStatusQuery } from "@/services/store/hooks";
import { Logo } from "../common/Logo";
import { useTranslations } from "next-intl";
import { buildMapEmbedUrl } from "@/lib/utils";
import { LegalFooterInfo } from "../legal/legal-footer-info";
import { LEGAL_INFO } from "@/lib/legal-info";
import { LEGAL_LINKS } from "@/lib/legal-links";
import { Tooltip } from "@heroui/react";


export function minutesToTime(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${m.toString().padStart(2, "0")}`;
}

export default function Footer() {
  const { data: location } = usePublicStoreLocationQuery();
  const { data: status } = useStoreStatusQuery()
  const { data: platforms = [] } = usePublicDeliveryPlatformsQuery();
  const hasCoords = location && location.lat !== 0 && location.lng !== 0;
  const t = useTranslations();
  const mapLat = location?.lat
  const mapLng = location?.lng
  const locationAddress = location?.address
  const mapEmbedUrl = buildMapEmbedUrl(mapLat, mapLng, locationAddress)

  const phone = location?.phone ?? null;
  const hours = status
    ? `${minutesToTime(status.openMinutes)} – ${minutesToTime(status.closeMinutes)}`
    : null;
  const NAV_LINKS = [
    { href: ROUTES.PRODUCTS, label: t('menu') },
    { href: ROUTES.PROMOTIONS, label: t('promotions') },
    { href: ROUTES.REFERRAL, label: t('referral_and_earn') },
    { href: ROUTES.ABOUT, label: t('about') },
    { href: ROUTES.FEEDBACK, label: t('feedback') },
  ] as const;
  return (
    <footer className="mt-auto border-t border-border bg-surface-soft">
      <div className="container mx-auto px-4 py-12 sm:px-6 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
          {/* Brand */}
          <div className="flex flex-col gap-4">
            <Logo horizontal={false} size="md" className="self-start" />
            {/* <p className="max-w-xs text-sm leading-relaxed text-muted">
              Stone-ground ceremonial matcha và các thức uống thủ công, chọn lọc kỹ lưỡng cho nghi thức thường ngày của bạn.
            </p> */}
          </div>

          {/* Navigation */}
          <div className="flex flex-col gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
              {t('explore')}
            </p>
            <ul className="flex flex-col gap-2">
              {NAV_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-sm text-foreground/65 transition-colors hover:text-kun-primary"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Store info */}
          {/* <div className="flex flex-col gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
              {t('store')}
            </p>
            <ul className="flex flex-col gap-3">
              {location?.address && (
                <li className="flex items-start gap-2.5 text-sm text-foreground/65">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-kun-primary" />
                  <span>{location.address}</span>
                </li>
              )}
              {hours && (
                <li className="flex items-center gap-2.5 text-sm text-foreground/65">
                  <Clock className="size-4 shrink-0 text-kun-primary" />
                  <span>{hours}, {t('every_day')}</span>
                </li>
              )}
              {phone && (
                <li className="flex items-center gap-2.5 text-sm text-foreground/65">
                  <Phone className="size-4 shrink-0 text-kun-primary" />
                  <a href={`tel:${phone.replace(/\s/g, "")}`} className="hover:text-kun-primary transition-colors">
                    {phone}
                  </a>
                </li>
              )}
            </ul>
            {hasCoords && (
              <a
                href={`https://www.google.com/maps?q=${location.lat},${location.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-fit items-center gap-1.5 rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-medium text-foreground/65 transition-colors hover:border-kun-primary/30 hover:text-kun-primary"
              >
                <MapPin className="size-3" />
                {t('view_on')} Google Maps
              </a>
            )}
          </div> */}

          <div className="flex flex-col gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("footer_owner_title")}</p>
            <ul className="space-y-2 text-xs text-foreground/65 flex flex-col">
              {/* <li className="font-semibold text-foreground/80">{LEGAL_INFO.owner}</li> */}
              {/* <li>{t("legal_entity_tax")}: {LEGAL_INFO.taxId}</li> */}
              {/* <li>{t("legal_entity_license")}: {LEGAL_INFO.license}</li> */}
              <Tooltip delay={0} closeDelay={0}>
                <Tooltip.Trigger>
                  <li className="flex items-start gap-2.5 text-sm text-foreground/65">
                    <UserStar className="mt-0.5 size-4 shrink-0 text-kun-primary" />
                    <span>{LEGAL_INFO.representative}</span>
                  </li>
                </Tooltip.Trigger>
                <Tooltip.Content>
                  {t("legal_entity_representative")}
                </Tooltip.Content>
              </Tooltip>
              {/* <li>{t("legal_entity_representative")}: {LEGAL_INFO.representative}</li> */}
              {location?.address && (
                <Tooltip delay={0} closeDelay={0}>
                  <Tooltip.Trigger>
                    <li className="flex items-start gap-2.5 text-sm text-foreground/65">
                      <MapPin className="mt-0.5 size-4 shrink-0 text-kun-primary" />
                      <span>{location.address}</span>
                    </li>
                  </Tooltip.Trigger>
                  <Tooltip.Content>
                    {t("legal_entity_address")}
                  </Tooltip.Content>
                </Tooltip>
              )}
              {hours && (
                <Tooltip delay={0} closeDelay={0}>
                  <Tooltip.Trigger>
                    <li className="flex items-start gap-2.5 text-sm text-foreground/65">
                      <Clock className="mt-0.5 size-4 shrink-0 text-kun-primary" />
                      <span>{t("every_day")} : {hours} </span>
                    </li>
                  </Tooltip.Trigger>
                  <Tooltip.Content>
                    {t("every_day")}
                  </Tooltip.Content>
                </Tooltip>
              )}
              {phone && (
                <Tooltip delay={0} closeDelay={0}>
                  <Tooltip.Trigger>
                    <li className="flex items-center gap-2.5 text-sm text-foreground/65">
                      <Phone className="size-4 shrink-0 text-kun-primary" />
                      <a href={`tel:${phone.replace(/\s/g, "")}`} className="hover:text-kun-primary transition-colors">
                        {phone}
                      </a>
                    </li>
                  </Tooltip.Trigger>
                  <Tooltip.Content>
                    {t("legal_entity_hotline")}
                  </Tooltip.Content>
                </Tooltip>
              )}
              <Tooltip delay={0} closeDelay={0}>
                <Tooltip.Trigger>
                  <li className="flex items-center gap-2.5 text-sm text-foreground/65">
                    <Mail className="size-4 shrink-0 text-kun-primary" />
                    <a href={`mailto:${LEGAL_INFO.email}`} className="hover:text-kun-primary transition-colors">
                      {LEGAL_INFO.email}
                    </a>
                  </li>
                </Tooltip.Trigger>
                <Tooltip.Content>
                  {t("legal_entity_email")}
                </Tooltip.Content>
              </Tooltip>
              <Tooltip delay={0} closeDelay={0}>
                <Tooltip.Trigger>
                  <li className="flex items-center gap-2.5 text-sm text-foreground/65">
                    <Globe className="size-4 shrink-0 text-kun-primary" />
                    <a href={LEGAL_INFO.domain} target="_blank" rel="noopener noreferrer" className="hover:text-kun-primary transition-colors">
                      {LEGAL_INFO.domain}
                    </a>
                  </li>
                </Tooltip.Trigger>
                <Tooltip.Content>
                  {t("legal_entity_domain")}
                </Tooltip.Content>
              </Tooltip>

            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("footer_policies_title")}</p>
            <ul className="space-y-2 text-xs text-foreground/65 flex flex-col">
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
          {/* Delivery platforms — only rendered when configured, sits between store info and map */}
          {platforms.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
                {t('order_on')}
              </p>
              <ul className="flex flex-col gap-3">
                {platforms.map((p) => (
                  <li key={p.id}>
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2.5 text-sm text-foreground/65 transition-colors hover:text-kun-primary"
                    >
                      <img
                        src={p.thumbnailUrl}
                        alt={p.name}
                        width={p.logoWidth}
                        height={p.logoHeight}
                        style={{ width: p.logoWidth, height: p.logoHeight }}
                        className="shrink-0 object-contain"
                      />
                      {p.displayMode === 'logo_and_text' && p.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}


          {/* Map — always last */}
          <div className="flex flex-col gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
              {t('location')}
            </p>
            <div className="h-44 w-full overflow-hidden rounded-2xl border border-black/6">
              {hasCoords ? (
                <iframe
                  title="Địa điểm giao hàng"
                  src={mapEmbedUrl!}
                  className="size-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-surface-card text-xs text-muted">
                  {t('not_config_location')}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-end gap-3 border-t border-black/6 pt-6 sm:flex-row sm:items-center">
          <p className="text-[12px] text-muted/80">{t("footer_copyright", { year: new Date().getFullYear(), owner: LEGAL_INFO.owner })}</p>
          {/* <div className="flex gap-4">
            <Link href={ROUTES.TERMS} className="text-xs text-muted/80 hover:text-foreground transition-colors">
              {t('terms')}
            </Link>
            <Link href={ROUTES.PRIVACY} className="text-xs text-muted/80 hover:text-foreground transition-colors">
              {t('privacy')}
            </Link>
            <Link href={ROUTES.PRICING_POLICY} className="text-xs text-muted/80 hover:text-foreground transition-colors">
              {t('pricing_policy')}
            </Link>
          </div> */}
        </div>
        {/* <div className="mt-12">
          <LegalFooterInfo />
        </div> */}
      </div>
    </footer>
  );
}
