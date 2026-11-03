import type { MetadataRoute } from "next";
import { env } from "@/config/env";
import { absoluteUrl } from "@/lib/seo";

export const revalidate = 3600;

// Site dùng localePrefix "never": 1 URL phục vụ cả vi/en theo cookie, nên không khai báo hreflang.

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${env.API_URL}${path}`, { next: { revalidate: 3600 } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticPages: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
    { path: "/", priority: 1.0, changeFrequency: "daily" },
    { path: "/menu", priority: 0.9, changeFrequency: "daily" },
    { path: "/promotions", priority: 0.8, changeFrequency: "daily" },
    { path: "/blog", priority: 0.7, changeFrequency: "weekly" },
    { path: "/group-order", priority: 0.6, changeFrequency: "monthly" },
    { path: "/referral", priority: 0.5, changeFrequency: "monthly" },
    { path: "/about", priority: 0.5, changeFrequency: "monthly" },
    { path: "/privacy", priority: 0.2, changeFrequency: "monthly" },
    { path: "/terms", priority: 0.2, changeFrequency: "monthly" },
  ];

  const [productsRaw, postsRaw] = await Promise.all([
    getJson<{ slug: string; isAvailable?: boolean; updatedAt?: string }[]>("/products"),
    getJson<unknown>("/blog/posts?limit=200&status=published"),
  ]);

  const products = Array.isArray(productsRaw) ? productsRaw.filter((p) => p.slug && p.isAvailable !== false) : [];
  const postList = (Array.isArray(postsRaw)
    ? postsRaw
    : Array.isArray((postsRaw as { data?: unknown })?.data)
      ? (postsRaw as { data: unknown[] }).data
      : []) as { slug?: string; updatedAt?: string; publishedAt?: string }[];

  return [
    ...staticPages.map(({ path, priority, changeFrequency }) => ({
      url: absoluteUrl(path),
      lastModified: now,
      changeFrequency,
      priority,
    })),
    ...products.map((p) => ({
      url: absoluteUrl(`/menu/${p.slug}`),
      lastModified: p.updatedAt ? new Date(p.updatedAt) : now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...postList
      .filter((p) => p.slug)
      .map((p) => ({
        url: absoluteUrl(`/blog/${p.slug}`),
        lastModified: new Date(p.updatedAt ?? p.publishedAt ?? now),
        changeFrequency: "weekly" as const,
        priority: 0.6,
      })),
  ];
}
