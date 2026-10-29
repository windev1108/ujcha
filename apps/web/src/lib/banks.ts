/** Mã ngân hàng theo chuẩn SePay (giá trị lưu ở API) + mã BIN NAPAS để tạo VietQR. */
export const VN_BANKS = [
  { value: "MB", label: "MBBank", bin: "970422" },
  { value: "Vietcombank", label: "Vietcombank", bin: "970436" },
  { value: "Techcombank", label: "Techcombank", bin: "970407" },
  { value: "BIDV", label: "BIDV", bin: "970418" },
  { value: "Vietinbank", label: "VietinBank", bin: "970415" },
  { value: "ACB", label: "ACB", bin: "970416" },
  { value: "TPBank", label: "TPBank", bin: "970423" },
  { value: "VPBank", label: "VPBank", bin: "970432" },
  { value: "Agribank", label: "Agribank", bin: "970405" },
  { value: "Sacombank", label: "Sacombank", bin: "970403" },
  { value: "VIB", label: "VIB", bin: "970441" },
  { value: "HDBank", label: "HDBank", bin: "970437" },
  { value: "SHB", label: "SHB", bin: "970443" },
  { value: "MSB", label: "MSB", bin: "970426" },
  { value: "OCB", label: "OCB", bin: "970448" },
  { value: "SeABank", label: "SeABank", bin: "970440" },
  { value: "Eximbank", label: "Eximbank", bin: "970431" },
  { value: "LPBank", label: "LPBank", bin: "970449" },
  { value: "ABBank", label: "ABBank", bin: "970425" },
  { value: "BacABank", label: "Bac A Bank", bin: "970409" },
  { value: "NamABank", label: "Nam A Bank", bin: "970428" },
  { value: "KienlongBank", label: "KienlongBank", bin: "970452" },
  { value: "NCB", label: "NCB", bin: "970419" },
  { value: "PGBank", label: "PGBank", bin: "970430" },
  { value: "VietABank", label: "VietABank", bin: "970427" },
  { value: "VietBank", label: "VietBank", bin: "970433" },
  { value: "WooriBank", label: "Woori Bank", bin: "970457" },
  { value: "PublicBank", label: "PublicBank", bin: "970439" },
] as const;

export function bankLabel(code: string): string {
  return VN_BANKS.find((b) => b.value === code)?.label ?? code;
}

/**
 * Ảnh VietQR chỉ gồm mã + logo VietQR ở giữa (mẫu qr_only) — có sẵn số tiền và nội dung,
 * app ngân hàng nào quét cũng điền tự động.
 */
export function buildTransferQrUrl(bank: string, acc: string, amount: number, des: string): string {
  const bankId = VN_BANKS.find((b) => b.value === bank)?.bin ?? bank;
  const params = new URLSearchParams({ amount: String(Math.round(amount)), addInfo: des });
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(acc)}-qr_only.png?${params.toString()}`;
}
