import { Transform } from 'class-transformer';
import { applyDecorators } from '@nestjs/common';
import { IsString, Matches } from 'class-validator';
import {
  type CountryCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';

export const DEFAULT_PHONE_COUNTRY: CountryCode = 'VN';
const E164_RE = /^\+[1-9]\d{6,14}$/;

/**
 * Đưa mọi cách nhập về E.164 (`+84912345678`) — dạng lưu cho tài khoản mới.
 * `0912345678`, `84912345678`, `+84 912 345 678`, `0084912345678` (country VN) → cùng 1 số.
 * Trả null nếu không phải số hợp lệ.
 */
export function normalizePhone(
  raw: unknown,
  country?: string | null,
): string | null {
  if (typeof raw !== 'string') return null;
  const cc: CountryCode =
    country && isSupportedCountry(country.toUpperCase())
      ? (country.toUpperCase() as CountryCode)
      : DEFAULT_PHONE_COUNTRY;

  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  const candidates: string[] = [];
  if (trimmed.startsWith('+')) candidates.push(`+${digits}`);
  else if (digits.startsWith('00')) candidates.push(`+${digits.slice(2)}`);
  else if (digits.startsWith('0')) candidates.push(digits);
  else candidates.push(`+${digits}`, digits);

  for (const c of candidates) {
    const parsed = c.startsWith('+')
      ? parsePhoneNumberFromString(c)
      : parsePhoneNumberFromString(c, cc);
    if (parsed?.isValid()) return parsed.number;
  }
  return null;
}

/** Biến thể để tìm kiếm "contains" khi admin gõ số kiểu `0969…` nhưng DB lưu `+84969…`. */
export function phoneSearchVariants(q: string): string[] {
  const digits = q.replace(/\D/g, '');
  if (digits.length < 3) return [];
  const out = new Set<string>([digits]);
  if (digits.startsWith('0')) out.add(digits.slice(1));
  if (digits.startsWith('84') && digits.length > 9) out.add(`0${digits.slice(2)}`);
  return [...out];
}

/**
 * Field SĐT của khách: tự chuẩn hoá về E.164 theo `countryCode` (ISO-2) cùng DTO, mặc định VN.
 * Phải đặt trên DTO có ValidationPipe `transform: true`.
 */
export function IsUserPhone() {
  return applyDecorators(
    Transform(({ value, obj }) =>
      normalizePhone(value, (obj as { countryCode?: string })?.countryCode) ??
      value,
    ),
    IsString(),
    Matches(E164_RE, { message: 'Số điện thoại không hợp lệ.' }),
  );
}

/** Điều kiện Prisma `OR` tìm theo SĐT (đã tính cả biến thể bỏ số 0 đầu). Rỗng nếu q không chứa đủ chữ số. */
export function phoneContainsFilters(q: string): { phone: { contains: string } }[] {
  return phoneSearchVariants(q).map((v) => ({ phone: { contains: v } }));
}

/**
 * Các dạng lưu CŨ của cùng 1 số (trước khi chuẩn hoá E.164): `0912345678`, `84912345678`.
 * Dùng làm fallback khi tra tài khoản để user cũ chưa được migrate vẫn đăng nhập được.
 */
export function legacyPhoneForms(e164: string): string[] {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return [];
  const national = String(parsed.nationalNumber);
  return [`0${national}`, `${parsed.countryCallingCode}${national}`];
}
