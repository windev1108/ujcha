import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { BlogPageShell } from "./components/BlogPageShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: t("blog_and_news"),
    description: "Khám phá công thức matcha, câu chuyện thương hiệu và tin tức mới nhất từ UjCha.",
    path: "/blog",
  });
}

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="size-8 animate-spin text-kun-primary" />
    </div>
  );
}

export default function BlogPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <BlogPageShell />
    </Suspense>
  );
}
