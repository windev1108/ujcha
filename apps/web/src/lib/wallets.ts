import { bankLabel } from "@/lib/banks";

export type WalletCode = "MOMO" | "ZALOPAY";

export const WALLETS: Array<{ value: WalletCode; label: string; logo: string }> = [
  { value: "MOMO", label: "MoMo", logo: "/images/wallets/momo.webp" },
  { value: "ZALOPAY", label: "ZaloPay", logo: "/images/wallets/zalo-pay.png" },
];

export const findWallet = (code: string | null | undefined) => WALLETS.find((w) => w.value === code);

export function isWalletCode(code: string | null | undefined): code is WalletCode {
  return !!findWallet(code);
}

/** Tên hiển thị của nơi nhận tiền: ví hoặc ngân hàng. */
export const payoutLabel = (code: string) => findWallet(code)?.label ?? bankLabel(code);

/** SĐT VN → 0xxxxxxxxx; null nếu sai. */
export function normalizeVnPhone(raw: string): string | null {
  const m = raw.replace(/[^\d+]/g, "").match(/^(?:\+?84|0)(\d{9})$/);
  return m ? `0${m[1]}` : null;
}

/** Kiểm tra nhanh phía client QR có dấu hiệu của ví đã chọn không (server kiểm tra lại). */
export const matchesWallet = (code: WalletCode, qr: string) =>
  code === "MOMO" ? qr.includes("MOMOW2W") : qr.includes("99ZP");