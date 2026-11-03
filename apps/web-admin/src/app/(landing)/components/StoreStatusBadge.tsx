"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { ROUTES } from "@/lib/routes";

import { fetchStoreLiveStatus, type StoreOperationStatus } from "@/services/admin/store-api";

const STYLE: Record<StoreOperationStatus, { label: string; cls: string; dot: string }> = {
  opening: { label: "Đang mở cửa", cls: "bg-green-50 text-green-700 ring-green-200", dot: "bg-green-500" },
  busy: { label: "Đang đông khách", cls: "bg-amber-50 text-amber-700 ring-amber-200", dot: "bg-amber-500" },
  closed: { label: "Đang đóng cửa", cls: "bg-red-50 text-red-600 ring-red-200", dot: "bg-red-500" },
};

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function StoreStatusBadge() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "store", "live-status"],
    queryFn: fetchStoreLiveStatus,
    refetchInterval: 60_000,
  });

  if (isLoading) return <span className="inline-block h-7 w-36 animate-pulse rounded-full bg-surface-card" />;
  if (!data) return null;

  const s = STYLE[data.effectiveStatus];
  const hint =
    data.status === "closed"
      ? data.statusReason?.trim() || "Admin đã tạm đóng"
      : !data.withinHours
        ? `Ngoài giờ · mở ${hhmm(data.openMinutes)}`
        : `${hhmm(data.openMinutes)} – ${hhmm(data.closeMinutes)}`;

  return (
    <Link
      href={ROUTES.STORE}
      title="Đổi trạng thái / giờ mở cửa"
      className={`inline-flex h-7 items-center gap-2 rounded-full px-3 text-xs font-semibold ring-1 transition-opacity hover:opacity-85 ${s.cls}`}
    >
      <span className="relative flex size-2">
        {data.effectiveStatus !== "closed" && (
          <span className={`absolute inset-0 animate-ping rounded-full opacity-60 ${s.dot}`} />
        )}
        <span className={`relative size-2 rounded-full ${s.dot}`} />
      </span>
      {s.label}
      <span className="font-medium opacity-70">· {hint}</span>
    </Link>
  );
}
