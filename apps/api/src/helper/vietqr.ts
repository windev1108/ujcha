/** Mã ngân hàng SePay mà phòng thu tiền nhận (khớp danh sách ngân hàng có icon trên web). */
export const SEPAY_BANK_CODES = [
  'MB', 'Vietcombank', 'Techcombank', 'BIDV', 'Vietinbank', 'ACB', 'TPBank', 'VPBank', 'Agribank',
  'Sacombank', 'VIB', 'HDBank', 'SHB', 'MSB', 'OCB', 'SeABank', 'Eximbank', 'LPBank', 'ShinhanBank',
  'ABBank', 'BacABank', 'NamABank', 'KienlongBank', 'NCB', 'PGBank', 'VietABank', 'VietBank', 'Woori',
  'PublicBank',
] as const;

/**
 * Ngân hàng SePay liên kết được để gửi webhook (supported trong qr.sepay.vn/banks.json).
 * Ngân hàng khác vẫn tạo QR được, nhưng phòng thu tiền chỉ xác nhận tay.
 */
export const SEPAY_WEBHOOK_BANK_CODES = [
  'MB', 'Vietcombank', 'Techcombank', 'BIDV', 'Vietinbank', 'ACB', 'TPBank', 'VPBank', 'Agribank',
  'Sacombank', 'VIB', 'HDBank', 'MSB', 'OCB', 'SeABank', 'Eximbank', 'LPBank', 'ShinhanBank', 'ABBank',
  'BacABank', 'KienlongBank', 'PublicBank',
] as const;

export function supportsSepayWebhook(code: string): boolean {
  return (SEPAY_WEBHOOK_BANK_CODES as readonly string[]).includes(code);
}

export function isSepayBankCode(code: string): boolean {
  return (SEPAY_BANK_CODES as readonly string[]).includes(code);
}
