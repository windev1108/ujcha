"use client";

import { Button, Card, CardContent, Input, Spinner, Switch } from "@heroui/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ImagePlus, PackageX, Pencil, Search, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { adminKeys } from "@/services/admin/keys";
import {
  fetchAdminToppings,
  deleteGlobalTopping,
  renameAdminTopping,
  setAdminToppingOutOfStock,
} from "@/services/admin/toppings-api";
import ToppingImageEditor from "./ToppingImageEditor";
import ToppingRecipeEditor from "./ToppingTabEditor";


export function ToppingsTab() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [imageKey, setImageKey] = useState<string | null>(null);
  const { data: toppings = [], isLoading } = useQuery({
    queryKey: adminKeys.toppings,
    queryFn: fetchAdminToppings,
  });

  const toggleMut = useMutation({
    mutationFn: (p: { name: string; isOutOfStock: boolean }) =>
      setAdminToppingOutOfStock(p.name, p.isOutOfStock),
    // Optimistic update — bật/tắt phản hồi ngay, không đợi network
    onMutate: async (p) => {
      await queryClient.cancelQueries({ queryKey: adminKeys.toppings });
      const prev = queryClient.getQueryData(adminKeys.toppings);
      queryClient.setQueryData(adminKeys.toppings, (old: any) =>
        (old ?? []).map((t: any) =>
          t.name === p.name ? { ...t, isOutOfStock: p.isOutOfStock } : t,
        ),
      );
      return { prev };
    },
    onError: (_err, _p, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(adminKeys.toppings, ctx.prev);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: adminKeys.toppings }),
  });

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);

  const renameMut = useMutation({
    mutationFn: (p: { name: string; newName: string }) => renameAdminTopping(p.name, p.newName),
    onSuccess: () => {
      setEditingKey(null);
      void queryClient.invalidateQueries({ queryKey: adminKeys.toppings });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setRenameError(msg ?? "Đổi tên thất bại — thử lại.");
    },
  });

  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteMut = useMutation({
    mutationFn: (name: string) => deleteGlobalTopping(name),
    onSuccess: () => {
      setConfirmDeleteKey(null);
      if (openKey === confirmDeleteKey) setOpenKey(null);
      void queryClient.invalidateQueries({ queryKey: adminKeys.toppings });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setDeleteError(msg ?? "Xoá thất bại — thử lại.");
    },
  });

  const submitRename = (name: string) => {
    const newName = draftName.trim();
    if (!newName || newName === name) return;
    setRenameError(null);
    renameMut.mutate({ name, newName });
  };

  const draftWillMerge = useMemo(() => {
    if (!editingKey) return false;
    const key = draftName.trim().toLowerCase();
    return !!key && key !== editingKey && toppings.some((t) => t.nameKey === key);
  }, [draftName, editingKey, toppings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return toppings;
    return toppings.filter((t) => t.name.toLowerCase().includes(q));
  }, [toppings, search]);

  const outOfStockCount = toppings.filter((t) => t.isOutOfStock).length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold text-[#1a3c34]">Topping hết hàng (toàn shop)</h2>
        <p className="text-sm text-foreground/50">
          Bật &quot;Hết hàng&quot; cho 1 tên topping — mọi sản phẩm có topping trùng tên sẽ tự ẩn
          topping đó trên app khách, không cần vào từng sản phẩm để tắt. Bấm biểu tượng bút để
          đổi tên, bấm vào ảnh để thêm/đổi ảnh — mọi sản phẩm có topping này sẽ cập nhật theo.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-foreground/35"
            aria-hidden
          />
          <Input
            aria-label="Tìm topping"
            placeholder="Tìm theo tên topping…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-full border border-black/10 bg-white pl-10 pr-4 text-sm shadow-sm"
          />
        </div>
        {outOfStockCount > 0 && (
          <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 ring-1 ring-amber-600/15">
            {outOfStockCount} topping đang hết hàng
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="flex flex-col divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/6 bg-white">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between px-5 py-3.5">
              <div className="h-4 w-40 animate-pulse rounded-lg bg-black/[0.06]" />
              <div className="h-5 w-9 animate-pulse rounded-full bg-black/[0.06]" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-black/10 bg-[#fafafa] py-16 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-[#f0f6f4]">
            <PackageX className="size-6 text-[#5a8f7a]" />
          </div>
          <p className="text-base font-semibold text-foreground">
            {toppings.length === 0 ? "Chưa có topping nào" : "Không tìm thấy topping nào"}
          </p>
          <p className="mt-1 text-sm text-foreground/50">
            {toppings.length === 0
              ? "Topping được lấy từ danh sách topping của tất cả sản phẩm."
              : "Thử từ khoá khác."}
          </p>
        </div>
      ) : (
        <Card className="overflow-hidden rounded-2xl border border-black/6 shadow-sm">
          <CardContent className="flex flex-col divide-y divide-black/6 p-0">
            {filtered.map((t) => (
              <div key={t.nameKey} className={t.isOutOfStock ? "bg-amber-50/50" : ""}>
                <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors">
                  <button
                    type="button"
                    aria-label={t.imageUrl ? `Đổi ảnh ${t.name}` : `Thêm ảnh ${t.name}`}
                    title={t.imageUrl ? "Đổi ảnh" : "Thêm ảnh"}
                    onClick={() => setImageKey((k) => (k === t.nameKey ? null : t.nameKey))}
                    className="group relative size-10 shrink-0 overflow-hidden rounded-xl ring-1 ring-black/8 transition hover:ring-[#1a3c34]/40"
                  >
                    {t.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.imageUrl} alt={t.name} className="size-full object-cover" />
                    ) : (
                      <span className="flex size-full items-center justify-center bg-surface-card text-base">🍡</span>
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <ImagePlus className="size-4" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1">
                    {editingKey === t.nameKey ? (
                      <form
                        className="flex items-center gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitRename(t.name);
                        }}
                      >
                        <Input
                          autoFocus
                          aria-label="Tên topping mới"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Escape") setEditingKey(null); }}
                          className="h-8 w-full max-w-xs rounded-full border border-black/16 bg-white px-3 text-sm"
                        />
                        <Button
                          isIconOnly size="sm" type="submit" aria-label="Lưu tên"
                          className="rounded-full bg-[#1a3c34] text-white"
                          isDisabled={renameMut.isPending || !draftName.trim() || draftName.trim() === t.name}
                        >
                          {renameMut.isPending ? <Spinner size="sm" /> : <Check className="size-3.5" />}
                        </Button>
                        <Button
                          isIconOnly size="sm" variant="ghost" aria-label="Huỷ"
                          className="rounded-full" onPress={() => setEditingKey(null)}
                        >
                          <X className="size-3.5" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-foreground">{t.name}</p>
                        <button
                          type="button"
                          aria-label={`Đổi tên ${t.name}`}
                          onClick={() => { setEditingKey(t.nameKey); setDraftName(t.name); setRenameError(null); }}
                          className="shrink-0 rounded-full p-1 text-foreground/35 transition hover:bg-black/6 hover:text-[#1a3c34]"
                        >
                          <Pencil className="size-3" />
                        </button>
                        <span className="shrink-0 text-[11px] text-foreground/40">· {t.productCount} món</span>
                      </div>
                    )}
                    {editingKey === t.nameKey && renameError && (
                      <p className="mt-1 text-xs text-red-600">{renameError}</p>
                    )}
                    {editingKey === t.nameKey && !renameError && draftWillMerge && (
                      <p className="mt-1 text-xs text-amber-700">
                        Tên này đã tồn tại — 2 topping sẽ được gộp làm một.
                      </p>
                    )}
                    <p className="truncate text-xs text-foreground/45">
                      {t.recipeItems.length === 0
                        ? "Chưa có định lượng"
                        : t.recipeItems
                          .map((r) => `${r.ingredientName} ${r.quantity}${r.unit}`)
                          .join(" · ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="rounded-full"
                      onPress={() => setOpenKey((k) => (k === t.nameKey ? null : t.nameKey))}
                    >
                      Định lượng
                    </Button>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${t.isOutOfStock
                        ? "bg-amber-100 text-amber-700"
                        : "bg-emerald-50 text-emerald-700"
                        }`}
                    >
                      {t.isOutOfStock ? "Hết hàng" : "Còn hàng"}
                    </span>
                    <Switch
                      isSelected={t.isOutOfStock}
                      onChange={(v) => toggleMut.mutate({ name: t.name, isOutOfStock: v })}
                      isDisabled={toggleMut.isPending}
                      aria-label={`Đánh dấu ${t.name} hết hàng`}
                    >
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      aria-label={`Xoá ${t.name}`}
                      className="rounded-full text-foreground/40 hover:bg-red-50 hover:text-[#c45c5c]"
                      onPress={() => { setConfirmDeleteKey(t.nameKey); setDeleteError(null); }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                {confirmDeleteKey === t.nameKey && (
                  <div className="flex flex-col gap-2 border-t border-red-100 bg-red-50/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-red-700">
                        Xoá &quot;{t.name}&quot; khỏi {t.productCount} món?
                      </p>
                      <p className="text-xs text-red-600/80">
                        Định lượng và trạng thái hết hàng của topping này cũng bị xoá. Đơn hàng cũ không bị ảnh hưởng. Không thể hoàn tác.
                      </p>
                      {deleteError && <p className="mt-1 text-xs font-semibold text-red-700">{deleteError}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button size="sm" variant="ghost" className="rounded-full" onPress={() => setConfirmDeleteKey(null)}>
                        Huỷ
                      </Button>
                      <Button
                        size="sm"
                        className="rounded-full bg-[#c45c5c] font-semibold text-white"
                        isDisabled={deleteMut.isPending}
                        onPress={() => deleteMut.mutate(t.name)}
                      >
                        {deleteMut.isPending ? <Spinner size="sm" /> : "Xoá khỏi tất cả món"}
                      </Button>
                    </div>
                  </div>
                )}
                {imageKey === t.nameKey && (
                  <ToppingImageEditor
                    key={`img-${t.nameKey}-${t.imageUrl ?? ""}`}
                    topping={t}
                    onClose={() => setImageKey(null)}
                  />
                )}
                {openKey === t.nameKey && (
                  <ToppingRecipeEditor
                    key={t.nameKey}
                    topping={t}
                    onClose={() => setOpenKey(null)}
                  />
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}