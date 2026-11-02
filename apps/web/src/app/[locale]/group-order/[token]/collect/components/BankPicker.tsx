"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { Check, ChevronDown, Landmark, Search, Zap } from "lucide-react";
import { VN_BANKS, bankIconSrc, findBank, type VnBank } from "@/lib/banks";

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

function BankMark({ bank, active }: { bank: VnBank; active?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex size-9 shrink-0 items-center justify-center rounded-full border bg-white p-1.5 ${
        active ? "border-[#1a3c34]/40" : "border-black/6"
      }`}
    >
      <Image src={bankIconSrc(bank)} alt="" width={24} height={24} className="size-6 object-contain" />
    </span>
  );
}

/** Ô chọn ngân hàng có tìm kiếm (gõ không dấu cũng được) — thay `<select>` mặc định của trình duyệt. */
export function BankPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const t = useTranslations();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const selected = findBank(value) ?? null;

  const options = useMemo(() => {
    const q = fold(query.trim());
    return q ? VN_BANKS.filter((b) => fold(`${b.label} ${b.value}`).includes(q)) : VN_BANKS;
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => searchRef.current?.focus());
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setQuery("");
      setCursor(Math.max(0, VN_BANKS.findIndex((b) => b.value === selected?.value)));
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    document.getElementById(`${listId}-${cursor}`)?.scrollIntoView({ block: "nearest" });
  }, [cursor, listId]);

  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative mt-1.5">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        className={`flex h-12 w-full items-center gap-3 rounded-2xl border bg-white px-3 text-left text-[15px] outline-none transition-colors ${
          open ? "border-[#1a3c34] ring-2 ring-[#99d6b3]/50" : "border-black/10 hover:border-black/16"
        }`}
      >
        {selected ? (
          <BankMark bank={selected} active />
        ) : (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#ededed] text-foreground/40">
            <Landmark className="size-4" />
          </span>
        )}
        <span className={`min-w-0 flex-1 truncate ${selected ? "font-semibold text-foreground" : "text-foreground/45"}`}>
          {selected?.label ?? t("collect_setup_bank_placeholder")}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-foreground/45 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            className="absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-2xl border border-black/6 bg-white shadow-[0_4px_20px_-8px_rgba(0,0,0,0.18)]"
          >
            <div className="flex items-center gap-2 border-b border-black/6 px-3">
              <Search className="size-4 shrink-0 text-foreground/40" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCursor((c) => Math.min(options.length - 1, c + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCursor((c) => Math.max(0, c - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    if (options[cursor]) pick(options[cursor].value);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setOpen(false);
                  }
                }}
                role="combobox"
                aria-controls={listId}
                aria-expanded
                aria-activedescendant={options[cursor] ? `${listId}-${cursor}` : undefined}
                autoComplete="off"
                placeholder={t("collect_setup_bank_search")}
                className="h-11 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-foreground/40"
              />
            </div>
            <ul id={listId} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain p-1.5">
              {options.length === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-foreground/50">{t("collect_setup_bank_empty")}</li>
              ) : (
                options.map((b, i) => {
                  const isSelected = b.value === selected?.value;
                  return (
                    <li
                      key={b.value}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={isSelected}
                      onPointerEnter={() => setCursor(i)}
                      onClick={() => pick(b.value)}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2.5 text-sm ${
                        i === cursor ? "bg-[#f0faf6]" : ""
                      }`}
                    >
                      <BankMark bank={b} active={isSelected} />
                      <span className={`min-w-0 flex-1 truncate ${isSelected ? "font-semibold text-[#1a3c34]" : "text-foreground"}`}>
                        {b.label}
                      </span>
                      {b.sepayWebhook && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#f0faf6] px-2 py-0.5 text-[10px] font-semibold text-[#26634d] ring-1 ring-[#99d6b3]/60">
                          <Zap className="size-2.5" /> {t("collect_setup_bank_auto_tag")}
                        </span>
                      )}
                      {isSelected && <Check className="size-4 shrink-0 text-[#1a3c34]" />}
                    </li>
                  );
                })
              )}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
