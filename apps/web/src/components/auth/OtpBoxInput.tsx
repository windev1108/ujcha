"use client";

import { useRef, type KeyboardEvent, type ClipboardEvent } from "react";

type Props = {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
};

const LEN = 6;

// value có thể chứa khoảng trắng ở ô trống: "12  5 " → ["1","2","","","5",""]
const toDigits = (v: string) =>
  Array.from({ length: LEN }, (_, i) => (v[i] && v[i] !== " " ? v[i] : ""));

export function OtpBoxInput({ value, onChange, autoFocus }: Props) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const emit = (d: string[]) => onChange(d.map((x) => x || " ").join("").trimEnd());
  const focusAt = (i: number) => inputRefs.current[Math.max(0, Math.min(LEN - 1, i))]?.focus();

  const handleChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    const d = toDigits(value);

    if (!clean) {
      d[index] = "";
      emit(d);
      return;
    }

    // Autofill / gợi ý OTP trên ô đầu: điền nguyên mã
    if (index === 0 && clean.length > 1) {
      const code = clean.slice(0, LEN).split("");
      emit(Array.from({ length: LEN }, (_, i) => code[i] ?? ""));
      focusAt(code.length);
      return;
    }

    d[index] = clean.slice(-1);
    emit(d);
    if (index < LEN - 1) focusAt(index + 1);
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    const d = toDigits(value);
    if (e.key === "Backspace") {
      if (d[index]) {
        d[index] = "";
        emit(d);
      } else if (index > 0) {
        e.preventDefault();
        d[index - 1] = "";
        emit(d);
        focusAt(index - 1);
      }
    } else if (e.key === "ArrowLeft") {
      focusAt(index - 1);
    } else if (e.key === "ArrowRight") {
      focusAt(index + 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, LEN);
    if (!text) return;
    emit(Array.from({ length: LEN }, (_, i) => text[i] ?? ""));
    focusAt(text.length);
  };

  const digits = toDigits(value);

  return (
    <div className="flex justify-center gap-2" role="group" aria-label="Mã OTP 6 chữ số">
      {digits.map((digit, i) => {
        const filled = digit !== "";
        return (
          <input
            key={i}
            ref={(el) => { inputRefs.current[i] = el; }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={i === 0 ? LEN : 1} // ô đầu nhận autofill cả mã
            value={digit}
            autoFocus={autoFocus && i === 0}
            autoComplete={i === 0 ? "one-time-code" : "off"}
            onChange={(e) => handleChange(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={handlePaste}
            onFocus={(e) => e.target.select()}
            className={`size-11 rounded-xl border-0 text-center text-lg font-bold tabular-nums ring-2 transition-all duration-150 outline-none
              ${filled
                ? "bg-[#1a3c34]/8 ring-[#1a3c34]/40 text-[#1a3c34]"
                : "bg-black/[0.04] ring-black/[0.10] text-foreground"
              }
              focus:bg-[#1a3c34]/6 focus:ring-[#1a3c34] focus:ring-2`}
            aria-label={`Chữ số thứ ${i + 1}`}
          />
        );
      })}
    </div>
  );
}