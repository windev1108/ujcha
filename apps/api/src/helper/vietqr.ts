/** Mã BIN NAPAS theo mã ngân hàng kiểu SePay (giá trị lưu trong DB). */
const BANK_BIN: Record<string, string> = {
  MB: '970422',
  Vietcombank: '970436',
  Techcombank: '970407',
  BIDV: '970418',
  Vietinbank: '970415',
  ACB: '970416',
  TPBank: '970423',
  VPBank: '970432',
  Agribank: '970405',
  Sacombank: '970403',
  VIB: '970441',
  HDBank: '970437',
  SHB: '970443',
  MSB: '970426',
  OCB: '970448',
  SeABank: '970440',
  Eximbank: '970431',
  LPBank: '970449',
  ABBank: '970425',
  BacABank: '970409',
  NamABank: '970428',
  KienlongBank: '970452',
  NCB: '970419',
  PGBank: '970430',
  VietABank: '970427',
  VietBank: '970433',
  WooriBank: '970457',
  PublicBank: '970439',
};

/** Ảnh VietQR mẫu qr_only (mã + logo VietQR ở giữa), có sẵn số tiền và nội dung chuyển khoản. */
export function vietQrImageUrl(bank: string, acc: string, amount: number, des: string): string {
  const bankId = BANK_BIN[bank] ?? bank;
  const params = new URLSearchParams({ amount: String(Math.round(amount)), addInfo: des });
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(acc)}-qr_only.png?${params.toString()}`;
}

/** Ảnh QR trơn (không logo, không chữ) — để đọc ra ma trận và vẽ lại trong Google Sheets. */
export function qrOnlyPngUrl(bank: string, acc: string, amount: number, des: string): string {
  const params = new URLSearchParams({ bank, acc, template: 'qronly', amount: String(Math.round(amount)), des });
  return `https://qr.sepay.vn/img?${params.toString()}`;
}
