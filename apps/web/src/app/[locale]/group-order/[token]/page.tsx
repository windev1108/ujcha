import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loader2 } from "lucide-react";
import { GroupOrderPageShell } from "./components/GroupOrderPageShell";
import { GroupOrderGoneShell } from "./components/GroupOrderGoneShell";
import type { GroupOrderState } from "@/services/group-order/api";
import { env } from "@/config/env";
import { ROUTES } from "@/lib/routes";
import { buildMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations();
  const go = await fetchGroupOrderSSR(token);
  const host = go?.participants.find((p) => p.isHost)?.name?.trim();
  const members = go?.participants.length ?? 0;
  return buildMetadata({
    title: t("group_order_session_title"),
    socialTitle: host ? `${host} mời bạn cùng đặt món tại UjCha` : "Đặt đơn nhóm cùng UjCha — Càng đông càng rẻ!",
    description:
      members > 1
        ? `${members} người đã tham gia. Chọn món của bạn, cả nhóm càng đông càng được giảm giá.`
        : "Chọn món của bạn trong đơn nhóm — càng đông người tham gia càng được giảm giá.",
    path: `/group-order/${token}`,
    noIndex: true,
  });
}

async function fetchGroupOrderSSR(token: string): Promise<GroupOrderState | null> {
  try {
    const res = await fetch(`${env.API_URL}/group-orders/${token}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return res.json() as Promise<GroupOrderState>;
  } catch {
    return null;
  }
}

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="size-8 animate-spin text-kun-primary" />
    </div>
  );
}

export default async function GroupOrderPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const go = await fetchGroupOrderSSR(token);

  if (!go) {
    return <GroupOrderGoneShell type="not_found" token={token} />;
  }

  if (go.status === "cancelled") {
    return <GroupOrderGoneShell type="dissolved" token={token} />;
  }

  if (new Date(go.expiresAt) < new Date()) {
    return <GroupOrderGoneShell type="expired" token={token} />;
  }

  if (go.status === "completed" && go.order?.paymentCode) {
    redirect(ROUTES.ORDER_DETAIL(go.order.paymentCode));
  }

  return (
    <Suspense fallback={<PageFallback />}>
      <GroupOrderPageShell />
    </Suspense>
  );
}
