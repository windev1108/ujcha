import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { GroupOrderLandingShell } from "./components/GroupOrderLandingShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: t("group_order_page_title"),
    socialTitle: "Đặt đơn nhóm cùng UjCha — Càng đông càng rẻ",
    description: "Gọi cả nhóm, giảm thật nhiều. Mời bạn bè cùng chọn món — càng đông càng nhiều ưu đãi.",
    path: "/group-order",
  });
}

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="size-8 animate-spin text-kun-primary" />
    </div>
  );
}

export default function GroupOrderLandingPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <GroupOrderLandingShell />
    </Suspense>
  );
}
