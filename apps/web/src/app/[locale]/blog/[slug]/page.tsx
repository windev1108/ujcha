import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { BlogPostShell } from "./components/BlogPostShell";
import { OG_IMAGE, SITE_URL, absoluteUrl, buildMetadata } from "@/lib/seo";

export const revalidate = 3600;

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

function stripHtml(html: string) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string; locale: string }> }
): Promise<Metadata> {
  const { slug, locale } = await params;
  try {
    const res = await fetch(`${API_URL}/blog/posts/${slug}`, {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return { title: "Bài viết" };
    const post = await res.json();
    const description = stripHtml(post.content ?? "").slice(0, 155);
    return buildMetadata({
      title: post.title,
      description,
      path: `/blog/${slug}`,
      type: "article",
      images: post.thumbnail ? [{ url: post.thumbnail, alt: post.title, width: 1200, height: 630 }] : undefined,
      extra: {
        publishedTime: post.publishedAt,
        modifiedTime: post.updatedAt,
        authors: ["UjCha"],
      },
    });
  } catch {
    return { title: "Bài viết" };
  }
}

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="size-8 animate-spin text-kun-primary" />
    </div>
  );
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string; locale: string }>;
}) {
  const { slug, locale } = await params;

  let structuredData: object | null = null;
  try {
    const res = await fetch(`${API_URL}/blog/posts/${slug}`, {
      next: { revalidate: 3600 },
    });
    if (res.ok) {
      const post = await res.json();
      const description = stripHtml(post.content ?? "").slice(0, 155);
      structuredData = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "@id": `${SITE_URL}/blog/${slug}`,
        headline: post.title,
        description,
        datePublished: post.publishedAt,
        dateModified: post.updatedAt ?? post.publishedAt,
        url: `${SITE_URL}/blog/${slug}`,
        image: post.thumbnail ?? absoluteUrl(OG_IMAGE.url),
        inLanguage: locale === "vi" ? "vi-VN" : "en-US",
        author: {
          "@type": "Organization",
          name: "UjCha",
          url: SITE_URL,
        },
        publisher: {
          "@type": "Organization",
          name: "UjCha",
          url: SITE_URL,
          logo: {
            "@type": "ImageObject",
            url: `${SITE_URL}/logo.png`,
          },
        },
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": `${SITE_URL}/blog/${slug}`,
        },
        isPartOf: {
          "@type": "Blog",
          name: "UjCha Blog",
          url: `${SITE_URL}/blog`,
        },
      };
    }
  } catch {
    // structured data is optional — page still renders
  }

  return (
    <>
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      )}
      <Suspense fallback={<PageFallback />}>
        <BlogPostShell slug={slug} />
      </Suspense>
    </>
  );
}
