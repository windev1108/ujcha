/**
 * Nội dung mã VietQR (chuẩn EMVCo của NAPAS) cho chuyển khoản nhanh 24/7 đến số tài khoản.
 * Tự dựng thay vì dùng ảnh có sẵn để chọn được mức sửa lỗi H — đủ chỗ đặt logo ngân hàng ở giữa.
 */

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) — trường 63 của EMVCo. */
function crc16(s: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(s)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Bỏ dấu và ký tự lạ — nhiều app ngân hàng từ chối nội dung có dấu. */
function plain(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .trim();
}

export function buildVietQrPayload(input: { bin: string; accountNumber: string; amount?: number; content?: string }): string {
  const amount = input.amount ? Math.round(input.amount) : 0;
  const content = input.content ? plain(input.content).slice(0, 50) : "";
  const merchant = field(
    "38",
    field("00", "A000000727") +
      field("01", field("00", input.bin) + field("01", input.accountNumber)) +
      field("02", "QRIBFTTA"),
  );
  const body =
    field("00", "01") +
    // Giống SePay: luôn "12" (mã động), kể cả khi không kèm số tiền — app ngân hàng nào cũng nhận.
    field("01", "12") +
    merchant +
    field("53", "704") +
    (amount ? field("54", String(amount)) : "") +
    field("58", "VN") +
    (content ? field("62", field("08", content)) : "") +
    "6304";
  return body + crc16(body);
}
