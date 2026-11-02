/**
 * Ngân hàng nhận tiền (đúng các ngân hàng có icon trong /images/banking) — đều tạo được QR.
 * `value` là mã ngân hàng kiểu SePay — giá trị lưu ở API.
 * `bin`: mã BIN NAPAS — dùng dựng mã VietQR.
 * `sepayWebhook`: SePay liên kết được để tự xác nhận; ngân hàng còn lại chỉ xác nhận tay.
 */
export const VN_BANKS = [
  { value: "MB", label: "MBBank", bin: "970422", icon: "mbbank-icon.webp", sepayWebhook: true },
  { value: "Vietcombank", label: "Vietcombank", bin: "970436", icon: "vietcombank-icon.webp", sepayWebhook: true },
  { value: "Techcombank", label: "Techcombank", bin: "970407", icon: "techcombank-icon.webp", sepayWebhook: true },
  { value: "BIDV", label: "BIDV", bin: "970418", icon: "bidv-icon.webp", sepayWebhook: true },
  { value: "Vietinbank", label: "VietinBank", bin: "970415", icon: "vietinbank-icon.webp", sepayWebhook: true },
  { value: "ACB", label: "ACB", bin: "970416", icon: "acb-icon.webp", sepayWebhook: true },
  { value: "TPBank", label: "TPBank", bin: "970423", icon: "tpbank-icon.webp", sepayWebhook: true },
  { value: "VPBank", label: "VPBank", bin: "970432", icon: "vpbank-icon.webp", sepayWebhook: true },
  { value: "Agribank", label: "Agribank", bin: "970405", icon: "agribank-icon.webp", sepayWebhook: true },
  { value: "Sacombank", label: "Sacombank", bin: "970403", icon: "sacombank-icon-dark.webp", sepayWebhook: true },
  { value: "VIB", label: "VIB", bin: "970441", icon: "vib-icon.webp", sepayWebhook: true },
  { value: "HDBank", label: "HDBank", bin: "970437", icon: "hdbank-icon.webp", sepayWebhook: true },
  { value: "SHB", label: "SHB", bin: "970443", icon: "shb-icon.webp", sepayWebhook: false },
  { value: "MSB", label: "MSB", bin: "970426", icon: "msb-icon.webp", sepayWebhook: true },
  { value: "OCB", label: "OCB", bin: "970448", icon: "ocb-icon.webp", sepayWebhook: true },
  { value: "SeABank", label: "SeABank", bin: "970440", icon: "seabank-icon.webp", sepayWebhook: true },
  { value: "Eximbank", label: "Eximbank", bin: "970431", icon: "eximbank-icon.webp", sepayWebhook: true },
  { value: "LPBank", label: "LPBank", bin: "970449", icon: "lienvietpostbank-icon.webp", sepayWebhook: true },
  { value: "ShinhanBank", label: "Shinhan Bank", bin: "970424", icon: "shinhan-icon.webp", sepayWebhook: true },
  { value: "ABBank", label: "ABBank", bin: "970425", icon: "abbank-icon.webp", sepayWebhook: true },
  { value: "BacABank", label: "Bac A Bank", bin: "970409", icon: "bacabank-icon.webp", sepayWebhook: true },
  { value: "NamABank", label: "Nam A Bank", bin: "970428", icon: "nama-icon.webp", sepayWebhook: false },
  { value: "KienlongBank", label: "KienlongBank", bin: "970452", icon: "kienlongbank-icon.webp", sepayWebhook: true },
  { value: "NCB", label: "NCB", bin: "970419", icon: "ncb-icon.webp", sepayWebhook: false },
  { value: "PGBank", label: "PGBank", bin: "970430", icon: "pgbank-icon.webp", sepayWebhook: false },
  { value: "VietABank", label: "VietABank", bin: "970427", icon: "vieta-icon.webp", sepayWebhook: false },
  { value: "VietBank", label: "VietBank", bin: "970433", icon: "vietbank-icon.webp", sepayWebhook: false },
  { value: "Woori", label: "Woori Bank", bin: "970457", icon: "woori-icon.webp", sepayWebhook: false },
  { value: "PublicBank", label: "PublicBank", bin: "970439", icon: "publicbank-icon.webp", sepayWebhook: true },
] as const;

export type VnBank = (typeof VN_BANKS)[number];

/** Mã cũ đã lưu trước khi đổi sang mã SePay. */
const LEGACY_CODES: Record<string, string> = { WooriBank: "Woori" };

export function findBank(code: string): VnBank | undefined {
  const value = LEGACY_CODES[code] ?? code;
  return VN_BANKS.find((b) => b.value === value);
}

export function supportsSepayWebhook(code: string): boolean {
  return findBank(code)?.sepayWebhook ?? false;
}

export function bankLabel(code: string): string {
  return findBank(code)?.label ?? code;
}

export function bankIconSrc(bank: VnBank): string {
  return `/images/banking/${bank.icon}`;
}

/** Tên chủ tài khoản như ngân hàng hiển thị: in hoa, không dấu. */
export function normalizeAccountName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}
