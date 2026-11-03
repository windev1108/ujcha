"use client";

import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";

import { adminKeys } from "@/services/admin/keys";
import { fetchAdminOverview } from "@/services/admin/overview-api";

import { DashboardMetricCards } from "./DashboardMetricCards";
import { DiscountAppliedCard } from "./DiscountAppliedCard";
import { InventoryStatusCard } from "./InventoryStatusCard";
import { RecentOrdersTable } from "./RecentOrdersTable";
import { StoreStatusBadge } from "./StoreStatusBadge";
import { TopProductsCard } from "./TopProductsCard";

const RevenueLineChart = dynamic(
  () => import("./RevenueLineChart").then((m) => ({ default: m.RevenueLineChart })),
  { ssr: false, loading: () => <div className="h-[320px] animate-pulse rounded-2xl bg-surface-card" /> },
);

const OrderTypeDonutChart = dynamic(
  () => import("./OrderTypeDonutChart").then((m) => ({ default: m.OrderTypeDonutChart })),
  { ssr: false, loading: () => <div className="h-[320px] animate-pulse rounded-2xl bg-surface-card" /> },
);

export function DashboardView() {
  const q = useQuery({
    queryKey: adminKeys.overview,
    queryFn: fetchAdminOverview,
  });

  const data = q.data;

  return (
    <div className="flex flex-col gap-8 pb-24">
      <header className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#5a8f7a]">
          Vận hành &amp; hiệu suất
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#1a3c34] sm:text-3xl">Tổng quan</h1>
          <StoreStatusBadge />
        </div>
        <p className="text-sm text-foreground/55">
          Số liệu 7 ngày gần nhất so với 7 ngày trước (UTC). Biểu đồ doanh thu theo ngày chỉ tính đơn đã thanh
          toán.
        </p>
      </header>

      {q.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800">
          Không tải được dữ liệu tổng quan. Thử tải lại trang.
        </div>
      ) : null}

      <DashboardMetricCards data={data} isLoading={q.isLoading} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RevenueLineChart data={data} isLoading={q.isLoading} />
        </div>
        <div className="lg:col-span-1">
          <OrderTypeDonutChart data={data} isLoading={q.isLoading} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TopProductsCard data={data} isLoading={q.isLoading} />
        <InventoryStatusCard data={data} isLoading={q.isLoading} />
        <DiscountAppliedCard data={data} isLoading={q.isLoading} />
      </div>

      <RecentOrdersTable data={data} isLoading={q.isLoading} />
    </div>
  );
}