"use client";

import { Button, Input, Spinner } from "@heroui/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";
import { useState } from "react";

import { adminKeys } from "@/services/admin/keys";
import { setAdminToppingImage } from "@/services/admin/toppings-api";
import type { AdminTopping } from "@/services/admin/types";

const isHttpUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);

export default function ToppingImageEditor({
  topping,
  onClose,
}: {
  topping: AdminTopping;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(topping.imageUrl ?? "");
  const [previewError, setPreviewError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = url.trim();
  const valid = !trimmed || isHttpUrl(trimmed);
  const unchanged = trimmed === (topping.imageUrl ?? "");

  const saveMut = useMutation({
    mutationFn: (imageUrl: string | null) => setAdminToppingImage(topping.name, imageUrl),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.toppings });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
      onClose();
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
      setError((Array.isArray(msg) ? msg[0] : msg) ?? "Lưu ảnh thất bại — thử lại.");
    },
  });

  return (
    <form
      className="flex flex-col gap-3 border-t border-black/6 bg-[#f7faf9] px-5 py-4 sm:flex-row sm:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || unchanged) return;
        setError(null);
        saveMut.mutate(trimmed || null);
      }}
    >
      <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl bg-white ring-1 ring-black/8">
        {trimmed && valid && !previewError ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={trimmed} alt={topping.name} className="size-full object-cover" onError={() => setPreviewError(true)} />
        ) : (
          <div className="flex size-full items-center justify-center text-foreground/30">
            <ImageOff className="size-5" />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="text-xs text-foreground/55">
          Ảnh của &quot;{topping.name}&quot; — áp dụng cho {topping.productCount} món có topping trùng tên.
        </p>
        <Input
          autoFocus
          aria-label="URL ảnh topping"
          placeholder="https://res.cloudinary.com/…/tran-chau.jpg"
          value={url}
          onChange={(e) => { setUrl(e.target.value); setPreviewError(false); setError(null); }}
          onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
          className="h-9 w-full rounded-full border border-black/16 bg-white px-3 text-sm"
        />
        {!valid ? (
          <p className="text-xs text-red-600">URL phải bắt đầu bằng http:// hoặc https://</p>
        ) : previewError ? (
          <p className="text-xs text-amber-700">Không tải được ảnh từ URL này — kiểm tra lại link.</p>
        ) : null}
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:pt-6">
        {topping.imageUrl && (
          <Button
            size="sm" variant="ghost"
            className="rounded-full text-[#c45c5c] hover:bg-red-50"
            isDisabled={saveMut.isPending}
            onPress={() => { setError(null); saveMut.mutate(null); }}
          >
            Gỡ ảnh
          </Button>
        )}
        <Button size="sm" variant="ghost" className="rounded-full" onPress={onClose}>Huỷ</Button>
        <Button
          size="sm" type="submit"
          className="rounded-full bg-[#1a3c34] font-semibold text-white"
          isDisabled={!valid || unchanged || saveMut.isPending}
        >
          {saveMut.isPending ? <Spinner size="sm" /> : "Lưu ảnh"}
        </Button>
      </div>
    </form>
  );
}
