import type { Metadata } from "next";

const rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://ujcha.vn";
export const SITE_URL = (rawSiteUrl.startsWith("http") ? rawSiteUrl : `https://${rawSiteUrl}`).replace(/\/+$/, "");

export const SITE_NAME = "UjCha";

/**
 * Ảnh share mặc định là file PNG tĩnh: Zalo/Messenger/Facebook cache rất gắt và hay bỏ qua ảnh
 * render động (trước đây /api/og trả 200 nhưng body rỗng → "unavailable image").
 * Đổi nội dung ảnh thì đổi cả `?v=` để crawler lấy lại.
 */
export const OG_IMAGE = {
  url: "/og/ujcha-og.png?v=1",
  width: 1200,
  height: 630,
  alt: "UjCha — Matcha, cà phê & trà thủ công",
  type: "image/png",
} as const;

type OgImage = { url: string; width?: number; height?: number; alt?: string; type?: string };

export function absoluteUrl(path = "/"): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Metadata đầy đủ cho 1 trang. Mỗi trang PHẢI đi qua đây khi khai báo openGraph, vì Next ghi đè
 * nguyên object openGraph của layout — quên `images` là link share mất thumbnail.
 */
export function buildMetadata({
  title,
  socialTitle,
  description,
  path,
  images,
  type = "website",
  noIndex = false,
  extra,
}: {
  /** Đi qua title template "%s | UjCha". */
  title?: string | { absolute: string };
  /** Tiêu đề khi share (mặc định = title + " | UjCha"). */
  socialTitle?: string;
  description: string;
  /** Đường dẫn canonical, ví dụ "/menu". */
  path: string;
  images?: OgImage[];
  type?: "website" | "article";
  noIndex?: boolean;
  extra?: Partial<NonNullable<Metadata["openGraph"]>>;
}): Metadata {
  const plainTitle = typeof title === "object" ? title.absolute : title;
  const shareTitle = socialTitle ?? (plainTitle ? (typeof title === "object" ? plainTitle : `${plainTitle} | ${SITE_NAME}`) : `${SITE_NAME} — Matcha & More`);
  const ogImages = images?.length ? images : [OG_IMAGE];
  const url = absoluteUrl(path);

  return {
    ...(title !== undefined && { title }),
    description,
    alternates: { canonical: url },
    openGraph: {
      type,
      siteName: SITE_NAME,
      locale: "vi_VN",
      url,
      title: shareTitle,
      description,
      images: ogImages,
      ...extra,
    } as Metadata["openGraph"],
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: ogImages.map((i) => i.url),
    },
    ...(noIndex && { robots: { index: false, follow: true } }),
  };
}
