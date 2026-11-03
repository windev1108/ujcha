"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { type CountryCode, DEFAULT_COUNTRY, defaultCountry, flagUrl, examplePhone, listCountries, phoneFromInput, rememberCountry, stripTrunkZero } from "@/lib/phone";

function Flag({ iso }: { iso: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ảnh cờ cố định 20×15 từ flagcdn
    <img
      src={flagUrl(iso, 40)}
      srcSet={`${flagUrl(iso, 40)} 1x, ${flagUrl(iso, 80)} 2x`}
      alt=""
      width={20}
      height={15}
      loading="lazy"
      className="h-[15px] w-5 shrink-0 rounded-[3px] object-cover ring-1 ring-black/10"
    />
  );
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  country: CountryCode;
  onCountryChange: (iso: CountryCode) => void;
  onBlur?: () => void;
  invalid?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  id?: string;
};

/** Ô SĐT có chọn mã vùng. Gõ gì giữ nấy; rời ô mà số đã hợp lệ thì bỏ số 0 đầu thừa. Submit chuẩn hoá về E.164 qua phoneFromInput. */
export function PhoneInput({
  value,
  onChange,
  country,
  onCountryChange,
  onBlur,
  invalid,
  autoFocus,
  placeholder,
  id,
}: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const countries = useMemo(() => listCountries(locale), [locale]);
  const current = countries.find((c) => c.iso === country) ?? countries[0];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\+/, "");
    if (!q) return countries;
    return countries.filter(
      (c) => c.name.toLowerCase().includes(q) || c.iso.toLowerCase() === q || c.dial.startsWith(q),
    );
  }, [countries, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (iso: CountryCode) => {
    onCountryChange(iso);
    rememberCountry(iso);
    setOpen(false);
    setQuery("");
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const ring = invalid ? "ring-red-300 focus-within:ring-red-400" : "ring-black/[0.08] focus-within:ring-[#1a3c34]/40";

  return (
    <div ref={rootRef} className="relative">
      <div className={`flex h-11 w-full items-stretch rounded-xl bg-black/[0.04] ring-1 transition focus-within:bg-white focus-within:ring-2 ${ring}`}>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={t("phone_country_label")}
          onClick={() => setOpen((v) => !v)}
          className="flex shrink-0 items-center gap-1.5 rounded-l-xl border-r border-black/[0.08] pl-3 pr-2 text-sm font-medium text-foreground/80 transition hover:bg-black/[0.03]"
        >
          <Flag iso={current.iso} />
          <span className="tabular-nums">+{current.dial}</span>
          <ChevronDown className={`size-3.5 text-foreground/40 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        <input
          ref={inputRef}
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoFocus={autoFocus}
          placeholder={placeholder ?? examplePhone(country)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            // Chỉ bỏ số 0 đầu khi số đã hoàn chỉnh & hợp lệ — đang gõ dở thì giữ nguyên.
            if (value.trim().startsWith("0") && phoneFromInput(value, country)) {
              onChange(stripTrunkZero(value, country));
            }
            onBlur?.();
          }}
          aria-invalid={invalid}
          className="min-w-0 flex-1 bg-transparent px-3 text-sm placeholder:text-foreground/30 focus:outline-none"
        />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-2xl border border-black/6 bg-white shadow-[0_4px_20px_-8px_rgba(0,0,0,0.18)]">
          <div className="relative border-b border-black/6">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-foreground/35" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, filtered.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const c = filtered[active];
                  if (c) pick(c.iso);
                } else if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
              placeholder={t("phone_country_search")}
              aria-controls={listId}
              className="h-11 w-full bg-transparent pl-10 pr-4 text-sm placeholder:text-foreground/35 focus:outline-none"
            />
          </div>
          <ul ref={listRef} id={listId} role="listbox" className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-4 py-3 text-sm text-muted">{t("phone_country_empty")}</li>
            ) : (
              filtered.map((c, i) => (
                <li
                  key={c.iso}
                  role="option"
                  aria-selected={c.iso === country}
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c.iso)}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm ${i === active ? "bg-black/[0.04]" : ""}`}
                >
                  <Flag iso={c.iso} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{c.name}</span>
                  <span className="tabular-nums text-muted">+{c.dial}</span>
                  {c.iso === country && <Check className="size-4 text-[#1a3c34]" />}
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Quốc gia đang chọn; khởi tạo VN để SSR khớp, sau mount mới lấy theo locale / lần chọn trước. */
export function usePhoneCountry() {
  const locale = useLocale();
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY);
  // Phụ thuộc localStorage/navigator (chỉ có ở client) — đọc sau mount để HTML SSR khớp lúc hydrate.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setCountry(defaultCountry(locale)), [locale]);
  return [country, setCountry] as const;
}
