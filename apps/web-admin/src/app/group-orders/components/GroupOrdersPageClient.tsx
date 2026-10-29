"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  ExternalLink,
  Languages,
  Loader2,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  Button,
  Card,
  CardContent,
  ListBox,
  Select,
  DateRangePicker,
  DateField,
  RangeCalendar,
  Input,
} from "@heroui/react";

import { adminKeys } from "@/services/admin/keys";
import {
  fetchActiveGroupOrders,
  type ActiveGroupOrder,
  GroupOrderListParams,
  GroupOrderStatus,
} from "@/services/admin/group-order-api";
import { parseDate } from "@internationalized/date";
import { GroupPromoConfigTab } from "./GroupPromoConfigTab";
import { useGroupPromoText } from "./group-promo-i18n";

type TabId = "active" | "config";

function fmtTime(iso: string) {
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeLeft(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "Hết hạn";
  const m = Math.floor(diff / 60_000);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}g ${m % 60}p` : `${m}p`;
}

const STATUS_MAP: Record<GroupOrderStatus, { label: string; cls: string }> = {
  collecting: { label: "Đang chọn món", cls: "bg-blue-50 text-blue-700 ring-blue-200" },
  locked: { label: "Đã chốt", cls: "bg-amber-50 text-amber-700 ring-amber-200" },
  completed: { label: "Hoàn thành", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  cancelled: { label: "Đã hủy", cls: "bg-red-50 text-red-600 ring-red-200" },
};

const STATUS_TABS: { value: GroupOrderStatus | ""; label: string }[] = [
  { value: "", label: "Tất cả" },
  { value: "collecting", label: "Đang chọn món" },
  { value: "locked", label: "Đã chốt" },
  { value: "completed", label: "Hoàn thành" },
  { value: "cancelled", label: "Đã hủy" },
];

const PAGE_SIZE = 20;

function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}


const ALL = "all";

function FilterSelect<T extends string>({
  label,
  allLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  allLabel: string;
  value: T | undefined;
  options: { id: T; label: string }[];
  onChange: (v: T | undefined) => void;
}) {
  const items = [{ id: ALL, label: allLabel }, ...options];
  return (
    <Select
      aria-label={label}
      className="w-full"
      placeholder={allLabel}
      value={value ?? ALL}
      onChange={(key) => onChange(key === ALL || key == null ? undefined : (key as T))}
    >
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {items.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

function DateRangeFilter({
  from,
  to,
  onChange,
}: {
  from?: string;
  to?: string;
  onChange: (from?: string, to?: string) => void;
}) {
  const value = from && to ? { start: parseDate(from), end: parseDate(to) } : null;

  return (
    <DateRangePicker
      aria-label="Khoảng ngày tạo"
      className="w-full"
      value={value}
      onChange={(range) => onChange(range?.start.toString(), range?.end.toString())}
    >
      <DateField.Group fullWidth>
        <DateField.Input slot="start">
          {(segment) => <DateField.Segment segment={segment} />}
        </DateField.Input>
        <DateRangePicker.RangeSeparator />
        <DateField.Input slot="end">
          {(segment) => <DateField.Segment segment={segment} />}
        </DateField.Input>
        <DateField.Suffix>
          <DateRangePicker.Trigger>
            <DateRangePicker.TriggerIndicator />
          </DateRangePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      <DateRangePicker.Popover>
        <RangeCalendar aria-label="Khoảng ngày tạo">
          <RangeCalendar.Header>
            <RangeCalendar.NavButton slot="previous" />
            <RangeCalendar.Heading />
            <RangeCalendar.NavButton slot="next" />
          </RangeCalendar.Header>
          <RangeCalendar.Grid>
            <RangeCalendar.GridHeader>
              {(day) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>}
            </RangeCalendar.GridHeader>
            <RangeCalendar.GridBody>
              {(date) => <RangeCalendar.Cell date={date} />}
            </RangeCalendar.GridBody>
          </RangeCalendar.Grid>
        </RangeCalendar>
      </DateRangePicker.Popover>
    </DateRangePicker>
  );
}

type Filters = Omit<GroupOrderListParams, "page" | "pageSize" | "search">;

// ── List Tab ───────────────────────────────────────────────────────────────────

function ActiveGroupOrdersTab() {
  const [filters, setFilters] = useState<Filters>({});
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const search = useDebounced(searchInput.trim());

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K] | "") => {
    setFilters((f) => ({ ...f, [key]: value || undefined }));
    setPage(1);
  };

  const params = useMemo<GroupOrderListParams>(
    () => ({ ...filters, search: search || undefined, page, pageSize: PAGE_SIZE }),
    [filters, search, page],
  );

  const hasFilter = Object.values(filters).some(Boolean) || searchInput !== "";

  const resetFilters = () => {
    setFilters({});
    setSearchInput("");
    setPage(1);
  };

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: [...adminKeys.activeGroupOrders, params],
    queryFn: () => fetchActiveGroupOrders(params),
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });

  const items = data?.data ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-4">
      {/* Status chips */}
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((s) => {
          const active = (filters.status ?? "") === s.value;
          return (
            <button
              key={s.value || "all"}
              type="button"
              onClick={() => setFilter("status", s.value)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 transition ${active
                ? "bg-[#1a3c34] text-white ring-[#1a3c34]"
                : "bg-white text-foreground/70 ring-black/10 hover:bg-black/4"
                }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Filter bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-3.5 -translate-y-1/2 text-foreground/40" />
          <Input
            aria-label="Tìm kiếm"
            className="w-full pl-9"
            placeholder="Tìm mã nhóm / tên host..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <FilterSelect
          label="Chế độ trả tiền"
          allLabel="Mọi chế độ trả tiền"
          value={filters.paymentMode}
          onChange={(v) => setFilter("paymentMode", v)}
          options={[
            { id: "host_pays", label: "Chủ trả" },
            { id: "split", label: "Chia tiền" },
          ]}
        />

        <FilterSelect
          label="Hình thức"
          allLabel="Mọi hình thức"
          value={filters.type}
          onChange={(v) => setFilter("type", v)}
          options={[
            { id: "delivery", label: "Giao hàng" },
            { id: "pickup", label: "Mang về" },
            { id: "table", label: "Tại bàn" },
          ]}
        />

        <FilterSelect
          label="Thanh toán"
          allLabel="Mọi thanh toán"
          value={filters.paymentType}
          onChange={(v) => setFilter("paymentType", v)}
          options={[
            { id: "cash", label: "Tiền mặt" },
            { id: "bank_transfer", label: "Chuyển khoản" },
          ]}
        />

        <div className="sm:col-span-2 lg:col-span-2">
          <DateRangeFilter
            from={filters.from}
            to={filters.to}
            onChange={(from, to) => {
              setFilters((f) => ({ ...f, from, to }));
              setPage(1);
            }}
          />
        </div>
      </div>
      {/* Summary row */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-foreground/55">
          {isLoading ? "Đang tải..." : `${total} đơn nhóm`}
        </p>
        <div className="flex items-center gap-2">
          {hasFilter && (
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5 rounded-full text-foreground/70"
              onPress={resetFilters}
            >
              <X className="size-3.5" />
              Xóa bộ lọc
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5 rounded-full text-foreground/70"
            onPress={() => void refetch()}
            isDisabled={isFetching}
          >
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-[#1a3c34]" />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-black/10 py-16 text-center">
          <Users className="size-10 te
          xt-foreground/20" />
          <div>
            <p className="text-sm font-semibold text-foreground/50">
              {hasFilter ? "Không có đơn nhóm nào khớp bộ lọc" : "Chưa có đơn nhóm nào"}
            </p>
          </div>
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 ${isFetching ? "opacity-70" : ""}`}>
          {items.map((go) => (
            <ActiveGroupOrderCard key={go.id} go={go} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full"
            isDisabled={page <= 1}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-sm text-foreground/60">
            {page} / {totalPages}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full"
            isDisabled={page >= totalPages}
            onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

function ActiveGroupOrderCard({ go }: { go: ActiveGroupOrder }) {
  const status = STATUS_MAP[go.status] ?? { label: go.status, cls: "bg-gray-50 text-gray-700 ring-gray-200" };
  const isOpen = go.status === "collecting" || go.status === "locked";
  const diff = new Date(go.expiresAt).getTime() - Date.now();
  const expiringSoon = isOpen && diff > 0 && diff < 15 * 60_000;

  return (
    <Link href={`/group-orders/${go.token}`} className="block">
      <Card className="rounded-2xl border border-black/[0.06] shadow-sm transition hover:border-[#1a3c34]/20 hover:shadow-md">
        <CardContent className="space-y-3 p-4">
          {/* Header row */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-mono text-xs font-bold tracking-wider text-foreground/50">
                {go.token}
              </p>
              {go.hostName && (
                <p className="mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-foreground">
                  <Crown className="size-3 text-amber-500" />
                  {go.hostName}
                </p>
              )}
            </div>
            <span className={`shrink-0 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${status.cls}`}>
              {status.label}
            </span>
          </div>

          {/* Stats row */}
          <div className="flex flex-wrap gap-2 text-[12px] text-foreground/60">
            <span className="flex items-center gap-1">
              <Users className="size-3.5" />
              {go.participantCount} thành viên
            </span>
            <span className="flex items-center gap-1">
              {go.paymentMode === "host_pays" ? "Chủ trả" : "Chia tiền"}
            </span>
            <span className="flex items-center gap-1">
              {go.type === "delivery" ? "Giao hàng" : go.type === "pickup" ? "Mang về" : "Tại bàn"}
            </span>
          </div>

          {/* Expiry */}
          {isOpen && (
            <div className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium ${expiringSoon ? "bg-red-50 text-red-600" : "bg-[#f9fafb] text-foreground/55"}`}>
              <Clock className="size-3.5 shrink-0" />
              <span>Hết hạn {timeLeft(go.expiresAt)} · {fmtTime(go.expiresAt)}</span>
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-0.5">
            <p className="text-[11px] text-foreground/40">Tạo {fmtTime(go.createdAt)}</p>
            <button
              type="button"
              onClick={(e) => {
                document.location.href = `/group-orders/${go.token}`;
              }}
              className="flex items-center gap-1 rounded-full border border-black/8 px-2.5 py-1 text-[11px] font-semibold text-foreground/60 transition hover:border-[#1a3c34]/30 hover:text-[#1a3c34]"
            >
              <ExternalLink className="size-3" />
              Xem đơn KH
            </button>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

// ── Page shell ─────────────────────────────────────────────────────────────────

export function GroupOrdersPageClient() {
  const [tab, setTab] = useState<TabId>("active");
  const { t, toggleLocale } = useGroupPromoText();

  const tabs: { id: TabId; label: string }[] = [
    { id: "active", label: t("tab_list") },
    { id: "config", label: t("tab_config") },
  ];

  return (
    <div className="flex flex-col gap-8 pb-24">
      <header className="relative overflow-hidden rounded-2xl border border-[#1a3c34]/10 bg-gradient-to-br from-[#1a3c34] to-[#2d4a43] px-6 py-6 shadow-[0_12px_40px_-16px_rgba(26,60,52,0.4)]">
        <div className="pointer-events-none absolute -right-8 -top-8 size-40 rounded-full bg-white/[0.04]" aria-hidden />
        <div className="relative flex flex-col gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-white/50">Group Order</p>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Đơn hàng nhóm</h1>
          <p className="max-w-lg text-sm text-white/60">{t("page_desc")}</p>
        </div>
        <button
          type="button"
          onClick={toggleLocale}
          className="absolute right-4 top-4 flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20"
        >
          <Languages className="size-3.5" />
          {t("lang_toggle")}
        </button>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-black/8 pb-1">
        {tabs.map((t) => (
          <Button
            key={t.id}
            type="button"
            size="sm"
            variant={tab === t.id ? "primary" : "ghost"}
            className={tab === t.id ? "rounded-full bg-[#1a3c34] font-semibold text-white" : "rounded-full text-foreground/75"}
            onPress={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {tab === "active" && <ActiveGroupOrdersTab />}
      {tab === "config" && <GroupPromoConfigTab />}
    </div>
  );
}
