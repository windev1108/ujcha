import { QRPay } from 'vietnam-qr-pay';

const WALLET_CODES = ['MOMO', 'ZALOPAY'];
const WALLET_RULES: Record<string, (q: QRPay) => boolean> = {
  MOMO: (q) => !!q.additionalData?.reference?.startsWith('MOMOW2W'),
  ZALOPAY: (q) => !!q.consumer?.bankNumber?.startsWith('99ZP'),
};
export function isWalletCode(code: string | null | undefined): boolean {
  return !!code && WALLET_CODES.includes(code);
}

/** SĐT VN → 0xxxxxxxxx; null nếu sai. */
export function normalizeVnPhone(raw: string): string | null {
  const m = raw.replace(/[^\d+]/g, '').match(/^(?:\+?84|0)(\d{9})$/);
  return m ? `0${m[1]}` : null;
}

/** Giữ phần định danh ví, bỏ số tiền/nội dung → QR tĩnh. null nếu không đọc được hoặc không thuộc ví đã chọn. */
export function normalizeWalletQr(
  content: string,
  wallet: string,
): string | null {
  if (!content || content.length > 1000) return null;
  try {
    const q = new QRPay(content);
    if (!q.isValid || !q.consumer?.bankNumber || !WALLET_RULES[wallet]?.(q))
      return null;
    q.amount = '';
    q.initMethod = '11';
    q.additionalData.purpose = '';
    return q.build();
  } catch {
    return null;
  }
}

/** Dựng QR động (kèm số tiền + nội dung) từ QR tĩnh đã lưu. */
export function buildWalletQr(
  base: string,
  amount?: number,
  purpose?: string,
): string {
  const q = new QRPay(base);
  if (amount && amount > 0) {
    q.amount = String(Math.round(amount));
    q.initMethod = '12';
  }
  if (purpose) q.additionalData.purpose = purpose;
  return q.build();
}
