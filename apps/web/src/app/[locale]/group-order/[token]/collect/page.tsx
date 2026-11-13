import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { CollectRoomShell } from "./components/CollectRoomShell";
import type { GroupOrderState } from "@/services/group-order/api";
import { env } from "@/config/env";
import { buildMetadata } from "@/lib/seo";

async function fetchGroupOrderSSR(token: string): Promise<GroupOrderState | null> {
  try {
    const res = await fetch(`${env.API_URL}/group-orders/${token}`, { cache: "no-store" });
    if (!res.ok) return null;
    return res.json() as Promise<GroupOrderState>;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations();
  const go = await fetchGroupOrderSSR(token);
  const host = go?.participants.find((p) => p.isHost)?.name?.trim();
  return buildMetadata({
    title: t("collect_page_title"),
    socialTitle: host ? t("collect_share_title", { name: host }) : t("collect_page_title"),
    description: host ? t("collect_share_text") : t("collect_share_text_generic"),
    path: `/group-order/${token}/collect`,
    noIndex: true,
  });
}

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="size-8 animate-spin text-kun-primary" />
    </div>
  );
}

export default async function GroupCollectPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <CollectRoomShell token={token} />
    </Suspense>
  );
}
