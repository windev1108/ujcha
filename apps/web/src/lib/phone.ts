import {
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from "libphonenumber-js";
import mobileExamples from "libphonenumber-js/mobile/examples";

export type { CountryCode };

export const DEFAULT_COUNTRY: CountryCode = "VN";
const COUNTRY_STORAGE_KEY = "ujcha_phone_country";

export type PhoneCountry = { iso: CountryCode; dial: string; name: string };

const cache = new Map<string, PhoneCountry[]>();

/** Mọi quốc gia libphonenumber hỗ trợ, tên theo ngôn ngữ UI, VN luôn đứng đầu. */
export function listCountries(locale: string): PhoneCountry[] {
  const hit = cache.get(locale);
  if (hit) return hit;
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([locale], { type: "region" });
  } catch {
    names = null;
  }
  const list = getCountries()
    .map((iso) => ({
      iso,
      dial: getCountryCallingCode(iso),
      name: names?.of(iso) ?? iso,
    }))
    .sort((a, b) => (a.iso === DEFAULT_COUNTRY ? -1 : b.iso === DEFAULT_COUNTRY ? 1 : a.name.localeCompare(b.name, locale)));
  cache.set(locale, list);
  return list;
}

export function asCountry(v: string | null | undefined): CountryCode | null {
  const up = v?.toUpperCase();
  return up && isSupportedCountry(up) ? (up as CountryCode) : null;
}

/** Quốc gia mặc định: lần chọn trước → locale "vi" = VN → vùng của trình duyệt → VN. */
export function defaultCountry(locale: string): CountryCode {
  if (typeof window !== "undefined") {
    try {
      const saved = asCountry(window.localStorage.getItem(COUNTRY_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      /* storage bị chặn */
    }
  }
  if (locale.toLowerCase().startsWith("vi")) return "VN";
  if (typeof navigator !== "undefined") {
    for (const tag of navigator.languages ?? [navigator.language]) {
      const region = asCountry(tag?.split("-")[1]);
      if (region) return region;
    }
  }
  return DEFAULT_COUNTRY;
}

export function rememberCountry(iso: CountryCode) {
  try {
    window.localStorage.setItem(COUNTRY_STORAGE_KEY, iso);
  } catch {
    /* storage bị chặn */
  }
}

/**
 * Cùng quy tắc với API (apps/api/src/helper/phone.ts): `0912345678`, `84912345678`, `+84 912 345 678`
 * đều → `+84912345678`. Trả null nếu không hợp lệ.
 */
export function normalizePhone(raw: string, country: CountryCode = DEFAULT_COUNTRY): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  const candidates: string[] = [];
  if (trimmed.startsWith("+")) candidates.push(`+${digits}`);
  else if (digits.startsWith("00")) candidates.push(`+${digits.slice(2)}`);
  else if (digits.startsWith("0")) candidates.push(digits);
  else candidates.push(`+${digits}`, digits);

  for (const c of candidates) {
    const parsed = c.startsWith("+") ? parsePhoneNumberFromString(c) : parsePhoneNumberFromString(c, country);
    if (parsed?.isValid()) return parsed.number;
  }
  return null;
}

/** Hiển thị: số VN dạng nội địa `0912 345 678`, nước khác dạng quốc tế `+1 213 373 4253`. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  // Tài khoản cũ có thể lưu 0969… / 84969… — đưa về E.164 trước khi format.
  const e164 = normalizePhone(phone);
  const parsed = e164 ? parsePhoneNumberFromString(e164) : undefined;
  if (!parsed?.isValid()) return phone;
  return parsed.country === "VN" ? parsed.formatNational() : parsed.formatInternational();
}

/** Giá trị đặt vào link mời `?ref=` — chỉ chữ số (dạng có mã vùng), không cần encode dấu `+`. */
export function refParamFromPhone(phone: string): string {
  return (normalizePhone(phone) ?? phone).replace(/\D/g, "");
}

/**
 * SĐT giới thiệu hiển thị ở MỌI nơi (profile, /referral, chip khi đăng ký): luôn dạng có mã vùng
 * `+84 912 345 678` — khớp với link `?ref=84912345678`, kể cả tài khoản cũ lưu 0912….
 */
export function formatRefPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const e164 = normalizePhone(phone);
  const parsed = e164 ? parsePhoneNumberFromString(e164) : undefined;
  return parsed?.isValid() ? parsed.formatInternational() : phone;
}

/** Ảnh cờ từ flagcdn.com (miễn phí, không cần key) — emoji cờ không hiển thị trên Windows. */
export function flagUrl(iso: string, width: 20 | 40 | 80 = 40): string {
  return `https://flagcdn.com/w${width}/${iso.toLowerCase()}.png`;
}

/** Ẩn bớt SĐT người giới thiệu khi hiển thị cho người khác. */
export function maskPhone(phone: string): string {
  const shown = formatRefPhone(phone);
  const digits = shown.replace(/\D/g, "");
  if (digits.length < 7) return shown;
  // Giữ mã vùng + 3 số đầu và 3 số cuối: +84 912 ••• 678
  const head = (parsePhoneNumberFromString(normalizePhone(phone) ?? "")?.countryCallingCode.length ?? 0) + 3;
  let seen = 0;
  return shown.replace(/\d/g, (d) => {
    seen += 1;
    return seen <= head || seen > digits.length - 3 ? d : "•";
  });
}

/** Số mẫu (không phải số thật) làm placeholder, theo định dạng nội địa của quốc gia. */
export function examplePhone(country: CountryCode): string {
  // Ô đã có mã vùng → bỏ tiền tố nội địa "0" của số mẫu (VN: "912 345 678", FR: "6 12 34 56 78").
  const formatted = getExampleNumber(country, mobileExamples)?.formatNational() ?? "";
  return KEEPS_LEADING_ZERO.has(country) ? formatted : formatted.replace(/^0\s?/, "");
}

/** Quốc gia mà số 0 đầu là một phần của số (không phải tiền tố nội địa) — không được tự xoá. */
const KEEPS_LEADING_ZERO = new Set<string>(["IT", "SM", "VA", "CI", "GA", "TG"]);

/** Ô đã chọn mã vùng → số 0 đầu (tiền tố nội địa) là thừa, bỏ đi khi gõ. Không đụng tới các chữ số khác. */
export function stripTrunkZero(raw: string, country: CountryCode): string {
  if (KEEPS_LEADING_ZERO.has(country) || raw.trim().startsWith("+")) return raw;
  return raw.replace(/^(\s*)0+/, "$1").trimStart();
}

/** Giá trị ô SĐT (đã chọn quốc gia) → E.164, hoặc null nếu chưa hợp lệ. VN: 0912…, 84912…, 912… đều → +84912…. */
export function phoneFromInput(raw: string, country: CountryCode): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("+")) {
    const parsed = parsePhoneNumberFromString(trimmed.replace(/\D/g, ""), country);
    if (parsed?.isValid()) return parsed.number;
  }
  return normalizePhone(trimmed, country);
}
