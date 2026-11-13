import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Categories } from "@/app/[locale]/(landing)/components/Categories";
import HeroSection from "@/app/[locale]/(landing)/components/Hero";
import { ProductGallery } from "@/app/[locale]/(landing)/components/ProductGallery";
import { PerksHub } from "@/app/[locale]/(landing)/components/PerksHub";
import { PromoBanner } from "@/app/[locale]/(landing)/components/PromoBanner";
import { ReviewShowcaseSection } from "@/app/[locale]/(landing)/components/ReviewShowcaseSection";
import { OG_IMAGE, SITE_URL, absoluteUrl, buildMetadata } from "@/lib/seo";
import { FreeUpgradeSection } from "./components/FreeUpgradeBannerCard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: { absolute: t("home_page_title") },
    socialTitle: "UjCha — Matcha & More",
    description:
      "Matcha Nhật, cà phê và trà thủ công pha mới từng ly, giao tận nơi tại Đà Nẵng. Đặt riêng hay rủ cả nhóm đều có ưu đãi.",
    path: "/",
  });
}

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "UjCha",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/logo.png`,
        width: 512,
        height: 512,
      },
      description:
        "UjCha là nền tảng đặt đồ uống matcha ceremonial grade, cà phê và trà thủ công tại Đà Nẵng, Việt Nam.",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Đà Nẵng",
        addressCountry: "VN",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "UjCha",
      description: "Marketplace đồ uống matcha, cà phê, trà thủ công tại Đà Nẵng",
      publisher: { "@id": `${SITE_URL}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${SITE_URL}/menu?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
      inLanguage: ["vi", "en"],
    },
    {
      "@type": "FoodEstablishment",
      "@id": `${SITE_URL}/#restaurant`,
      name: "UjCha",
      description:
        "Matcha ceremonial grade, cà phê và đồ uống thủ công. Nguồn gốc bền vững, giao hàng tận nơi tại Đà Nẵng.",
      url: SITE_URL,
      image: absoluteUrl(OG_IMAGE.url),
      logo: `${SITE_URL}/logo.png`,
      address: {
        "@type": "PostalAddress",
        addressLocality: "Đà Nẵng",
        addressRegion: "Đà Nẵng",
        addressCountry: "VN",
      },
      servesCuisine: ["Matcha", "Coffee", "Tea", "Beverages"],
      hasMenu: `${SITE_URL}/menu`,
      priceRange: "$$",
      currenciesAccepted: "VND",
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      <div className="flex flex-col">
        <HeroSection />
        <PerksHub />
        <Categories />
        <ProductGallery />
        <ReviewShowcaseSection />
        <PromoBanner />
      </div>
    </>
  );
}
