import type { useTranslations } from "next-intl";

export const RESEND_COOLDOWN_SECONDS = 180; // khớp OTP_DEFAULTS.COOLDOWN_SECONDS ở BE

export type ApiError = { message: string; code?: string; retryAfterSeconds?: number };

export function getApiError(e: unknown, fallback = ""): ApiError {
  const err = e as {
    response?: { data?: { message?: string; code?: string; retryAfterSeconds?: number } };
    message?: string;
  };
  const d = err.response?.data;
  return {
    message: d?.message ?? err.message ?? fallback,
    code: d?.code,
    retryAfterSeconds: d?.retryAfterSeconds,
  };
}

const ERROR_KEYS: Record<string, string> = {
  PHONE_ALREADY_EXISTS: "error_phone_exists",
  USER_NOT_FOUND: "error_user_not_found",
  OTP_COOLDOWN: "error_otp_cooldown",
  OTP_EXPIRED: "error_otp_expired",
  OTP_ALREADY_USED: "error_otp_used",
  OTP_INVALID: "error_otp_invalid",
  OTP_TOO_MANY_ATTEMPTS: "error_otp_too_many",
  OTP_NOT_FOUND_OR_INACTIVE: "error_otp_not_found",
  SMS_SEND_FAILED: "error_sms_failed",
};

export function localizeError(
  t: ReturnType<typeof useTranslations>,
  e: unknown,
  fallback: string,
): string {
  const err = getApiError(e, fallback);
  const key = err.code ? ERROR_KEYS[err.code] : undefined;
  return key
    ? t(key as never, { seconds: err.retryAfterSeconds ?? 0 } as never)
    : err.message || fallback;
}