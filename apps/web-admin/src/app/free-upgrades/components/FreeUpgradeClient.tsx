"use client";

import { Button, Card, CardContent, Input, Label, Switch } from "@heroui/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { useAppDialog } from "@/components/common/app-dialog-provider";
import { adminFieldStack, adminInputClass, adminLabelClass } from "@/lib/admin-form-classes";
import { adminKeys } from "@/services/admin/keys";
import {
  createFreeUpgrade,
  deleteFreeUpgrade,
  fetchFreeUpgrades,
  updateFreeUpgrade,
  type FreeUpgrade,
  type FreeUpgradeBody,
} from "@/services/admin/free-upgrade-api";

const fmtVnd = (n: number) => new Intl.NumberFormat("vi-VN").format(n) + "đ";
const toLocalInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "";
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

const CHANNELS = [
  { id: "delivery", label: "Giao hàng (đơn thường)", disabled: false },
  { id: "pickup", label: "Mang đi", disabled: false },
  { id: "table", label: "Tại bàn", disabled: false },
  { id: "group", label: "Đơn nhóm", disabled: false },
] as const;

const EMPTY: FreeUpgradeBody = {
  name: "",
  isActive: true,
  maxDrinkPrice: 0,
  maxCupsPerOrder: 1,
  startsAt: null,
  endsAt: null,
  channels: [],
  freeUpsize: true,
  freeTopping: false,
  allowBoth: true,
  maxUpsizeValue: 0,
  maxToppingValue: 0,
};

function statusOf(p: FreeUpgrade) {
  const now = Date.now();
  if (!p.isActive) return "Đang tắt";
  if (p.startsAt && new Date(p.startsAt).getTime() > now) return "Sắp diễn ra";
  if (p.endsAt && new Date(p.endsAt).getTime() < now) return "Đã kết thúc";
  return "Đang chạy";
}

export function FreeUpgradeClient() {
  const qc = useQueryClient();
  const { showAlert } = useAppDialog();
  const { data = [], isLoading } = useQuery({ queryKey: adminKeys.freeUpgrades, queryFn: fetchFreeUpgrades });
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<FreeUpgradeBody>(EMPTY);

  const done = () => {
    void qc.invalidateQueries({ queryKey: adminKeys.freeUpgrades });
    setEditingId(null);
  };
  const onError = async (e: unknown) => showAlert((e as Error).message || "Có lỗi xảy ra.", "Lỗi");

  const saveMut = useMutation({
    mutationFn: () => (editingId === "new" ? createFreeUpgrade(form) : updateFreeUpgrade(editingId!, form)),
    onSuccess: done,
    onError,
  });
  const toggleMut = useMutation({
    mutationFn: (p: FreeUpgrade) => updateFreeUpgrade(p.id, { isActive: !p.isActive }),
    onSuccess: done,
    onError,
  });
  const deleteMut = useMutation({ mutationFn: deleteFreeUpgrade, onSuccess: done, onError });

  const startEdit = (p?: FreeUpgrade) => {
    setEditingId(p ? p.id : "new");
    setForm(
      p
        ? {
          name: p.name,
          isActive: p.isActive,
          freeUpsize: p.freeUpsize,
          freeTopping: p.freeTopping,
          allowBoth: p.allowBoth,
          maxUpsizeValue: Number(p.maxUpsizeValue),
          maxToppingValue: Number(p.maxToppingValue),
          maxDrinkPrice: Number(p.maxDrinkPrice),
          maxCupsPerOrder: p.maxCupsPerOrder,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          channels: p.channels,
        }
        : EMPTY,
    );
  };
  const num = (k: "maxDrinkPrice" | "maxUpsizeValue" | "maxToppingValue" | "maxCupsPerOrder") => ({
    type: "number" as const,
    min: 0,
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: Number(e.target.value) })),
    className: adminInputClass,
  });
  const valid = form.name.trim().length > 0 && form.maxCupsPerOrder >= 1 &&
    (!form.startsAt || !form.endsAt || new Date(form.startsAt) < new Date(form.endsAt));

  return (
    <div className="flex flex-col gap-8 pb-16">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#5a8f7a]">Khuyến mãi</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#1a3c34] sm:text-3xl">Free Upsize / Topping</h1>
          <p className="mt-2 max-w-2xl text-sm text-foreground/55">
            Bật chương trình để hệ thống tự miễn phí nâng size hoặc topping cho ly đủ điều kiện. Chương trình đang chạy sẽ hiện ở trang chủ.
          </p>
        </div>
        <Button className="w-fit rounded-full bg-[#1a3c34] px-6 font-semibold text-white" onPress={() => startEdit()}>
          <Plus className="size-4" /> Thêm chương trình
        </Button>
      </header>

      {editingId && (
        <Card className="rounded-2xl border border-black/6 shadow-sm">
          <CardContent className="grid gap-5 px-5 py-5 md:grid-cols-2">
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Tên chương trình *</Label>
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Free upsize cuối tuần" className={adminInputClass} />
            </div>
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Giá ly tối đa (đ, 0 = không giới hạn)</Label>
              <Input {...num("maxDrinkPrice")} step={1000} />
            </div>
            <div className={`${adminFieldStack} md:col-span-2`}>
              <Label className={adminLabelClass}>Ưu đãi tặng kèm</Label>
              <div className="grid gap-3 md:grid-cols-2">
                {([
                  { flag: "freeUpsize", title: "Miễn phí upsize", cap: "maxUpsizeValue" },
                  { flag: "freeTopping", title: "Miễn phí topping", cap: "maxToppingValue" },
                ] as const).map((b) => (
                  <div key={b.flag} className="flex flex-col gap-3 rounded-xl border border-black/8 p-3">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={form[b.flag]}
                        onChange={(e) => setForm((f) => ({ ...f, [b.flag]: e.target.checked }))}
                      />
                      {b.title}
                    </label>
                    {form[b.flag] && (
                      <div className={adminFieldStack}>
                        <Label className={adminLabelClass}>Tối đa mỗi ly (đ, 0 = không giới hạn)</Label>
                        <Input {...num(b.cap)} step={1000} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Giá ly tối đa (đ, 0 = không giới hạn)</Label>
              <Input {...num("maxDrinkPrice")} step={1000} />
            </div>
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Số ly tối đa mỗi đơn</Label>
              <Input {...num("maxCupsPerOrder")} min={1} />
            </div>
            <div />
         
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Bắt đầu (để trống = ngay)</Label>
              <Input type="datetime-local" value={toLocalInput(form.startsAt)} onChange={(e) => setForm((f) => ({ ...f, startsAt: fromLocalInput(e.target.value) }))} className={adminInputClass} />
            </div>
            <div className={adminFieldStack}>
              <Label className={adminLabelClass}>Kết thúc (để trống = không thời hạn)</Label>
              <Input type="datetime-local" value={toLocalInput(form.endsAt)} onChange={(e) => setForm((f) => ({ ...f, endsAt: fromLocalInput(e.target.value) }))} className={adminInputClass} />
            </div>
            <div className={`${adminFieldStack} md:col-span-2`}>
              <Label className={adminLabelClass}>Áp dụng cho</Label>

              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {CHANNELS.map((c) => (
                  <label key={c.id} className={`flex items-center gap-2 text-sm ${c.disabled ? "opacity-50" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={c.disabled}
                      checked={form.channels.includes(c.id)}
                      onChange={() =>
                        setForm((f) => ({
                          ...f,
                          channels: f.channels.includes(c.id)
                            ? f.channels.filter((x) => x !== c.id)
                            : [...f.channels, c.id],
                        }))
                      }
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </div>
                 {form.freeUpsize && form.freeTopping && (
              <div role="radiogroup" aria-label="Cách áp dụng" className="mt-3 grid gap-3 md:grid-cols-2">
                {[
                  { value: true, title: "Cả hai trên một ly", desc: "Ly đủ điều kiện được free upsize và 1 topping." },
                  { value: false, title: "Chỉ 1 trong 2", desc: "Mỗi ly chỉ nhận 1 ưu đãi: ưu tiên upsize, nếu không dùng upsize thì được 1 topping." },
                ].map((o) => {
                  const active = form.allowBoth === o.value;
                  return (
                    <button
                      key={String(o.value)}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setForm((f) => ({ ...f, allowBoth: o.value }))}
                      className={`rounded-xl border p-3 text-left transition-colors ${active ? "border-[#1a3c34] bg-[#f0faf6]" : "border-black/10 bg-white hover:border-black/20"
                        }`}
                    >
                      <span className="block text-sm font-semibold text-foreground">{o.title}</span>
                      <span className="mt-0.5 block text-xs text-foreground/55">{o.desc}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-foreground/45 md:col-span-2">
              Nếu nhiều chiến dịch cùng chạy trên một kênh, chỉ chiến dịch tạo mới nhất được áp dụng. Muốn dùng chiến dịch cũ thì tắt chiến dịch mới.
            </p>
            <div className="flex gap-2 md:col-span-2">
              <Button className="rounded-full bg-[#1a3c34] px-6 font-semibold text-white" isDisabled={!valid || saveMut.isPending} onPress={() => saveMut.mutate()}>
                {saveMut.isPending ? "Đang lưu…" : "Lưu"}
              </Button>
              <Button variant="ghost" className="rounded-full" onPress={() => setEditingId(null)}>Huỷ</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {!isLoading && data.length === 0 && (
          <p className="text-sm text-foreground/45">Chưa có chương trình nào.</p>
        )}
        {data.map((p) => (
          <Card key={p.id} className="rounded-2xl border border-black/6 shadow-sm">
            <CardContent className="flex flex-col gap-3 px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Gift className="size-4 text-[#1a3c34]" />
                  <p className="font-semibold text-[#1a3c34]">{p.name}</p>
                </div>
                <Switch isSelected={p.isActive} onChange={() => toggleMut.mutate(p)} isDisabled={toggleMut.isPending}>
                  <Switch.Control><Switch.Thumb /></Switch.Control>
                </Switch>
              </div>
              <p className="text-xs text-foreground/60">
                {[p.freeUpsize && "Free upsize", p.freeTopping && "Free topping"].filter(Boolean).join(" + ")} · {statusOf(p)}
                {Number(p.maxDrinkPrice) > 0 && ` · ly ≤ ${fmtVnd(Number(p.maxDrinkPrice))}`}
                {p.freeUpsize && Number(p.maxUpsizeValue) > 0 && ` · upsize ≤ ${fmtVnd(Number(p.maxUpsizeValue))}`}
                {p.freeTopping && Number(p.maxToppingValue) > 0 && ` · topping ≤ ${fmtVnd(Number(p.maxToppingValue))}`}
                {` · ${p.maxCupsPerOrder} ly/đơn`}
              </p>
              <p className="text-[11px] text-foreground/45">
                Áp dụng: {CHANNELS.filter((c) => p.channels.includes(c.id)).map((c) => c.label).join(" · ") || "Chưa chọn kênh nào"}
              </p>
              <p className="text-[11px] text-foreground/45">
                {p.startsAt ? new Date(p.startsAt).toLocaleString("vi-VN") : "Ngay"} →{" "}
                {p.endsAt ? new Date(p.endsAt).toLocaleString("vi-VN") : "Không thời hạn"}
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" className="rounded-full" onPress={() => startEdit(p)}><Pencil className="size-3.5" /> Sửa</Button>
                <Button size="sm" variant="ghost" className="rounded-full text-red-600" onPress={() => deleteMut.mutate(p.id)}><Trash2 className="size-3.5" /> Xoá</Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}