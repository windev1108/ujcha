import { inflateSync } from 'node:zlib';

/**
 * Đọc ảnh PNG của một mã QR (không logo, nền trắng) thành ma trận ô đen/trắng — để vẽ lại
 * QR bằng màu nền ô Google Sheets, vì Sheets chặn IMAGE() với file tạo qua API.
 * Chỉ dùng thư viện chuẩn: tách chunk PNG, giải nén IDAT, bỏ filter từng dòng.
 */

interface DecodedPng {
  width: number;
  height: number;
  /** true = điểm tối */
  dark: (x: number, y: number) => boolean;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(buf: Buffer): DecodedPng {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Không phải file PNG');
  let p = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (interlace !== 0) throw new Error('PNG interlace chưa hỗ trợ');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`PNG color type ${colorType} chưa hỗ trợ`);
  if (colorType === 3 && !palette) throw new Error('PNG thiếu bảng màu');

  const raw = inflateSync(Buffer.concat(idat));
  const bitsPerPixel = channels * bitDepth;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      const v = line[i];
      out[i] =
        (filter === 0 ? v
          : filter === 1 ? v + a
          : filter === 2 ? v + b
          : filter === 3 ? v + ((a + b) >> 1)
          : v + paeth(a, b, c)) & 0xff;
    }
  }

  const sample = (x: number, y: number, ch: number): number => {
    if (bitDepth === 8) return pixels[y * stride + x * channels + ch];
    if (bitDepth === 16) return pixels[y * stride + (x * channels + ch) * 2];
    const bitPos = x * bitDepth;
    const byte = pixels[y * stride + (bitPos >> 3)];
    const shift = 8 - bitDepth - (bitPos & 7);
    return (byte >> shift) & ((1 << bitDepth) - 1);
  };
  const luminance = (x: number, y: number): number => {
    if (colorType === 3) {
      const i = sample(x, y, 0) * 3;
      return (palette![i] * 299 + palette![i + 1] * 587 + palette![i + 2] * 114) / 1000;
    }
    const max = bitDepth === 16 ? 255 : (1 << bitDepth) - 1;
    const scale = (v: number) => (bitDepth >= 8 ? v : (v * 255) / max);
    if (colorType === 0 || colorType === 4) {
      const alpha = colorType === 4 ? scale(sample(x, y, 1)) / 255 : 1;
      return 255 - (255 - scale(sample(x, y, 0))) * alpha;
    }
    const alpha = colorType === 6 ? sample(x, y, 3) / 255 : 1;
    const l = (sample(x, y, 0) * 299 + sample(x, y, 1) * 587 + sample(x, y, 2) * 114) / 1000;
    return 255 - (255 - l) * alpha;
  };
  return { width, height, dark: (x, y) => luminance(x, y) < 128 };
}

/**
 * Lấy ma trận module của QR trong ảnh: tìm góc trên-trái của ô định vị (finder, rộng 7 module)
 * để suy ra cỡ module, rồi lấy mẫu tâm từng module.
 */
export function qrMatrixFromPng(buf: Buffer): boolean[][] {
  const img = decodePng(buf);
  let top = -1;
  let left = -1;
  for (let y = 0; y < img.height && top < 0; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.dark(x, y)) {
        top = y;
        left = x;
        break;
      }
    }
  }
  if (top < 0) throw new Error('Ảnh không có mã QR');
  let run = 0;
  while (left + run < img.width && img.dark(left + run, top)) run++;
  const module = run / 7;
  let right = img.width - 1;
  while (right > left && !img.dark(right, top)) right--;
  const size = Math.round((right - left + 1) / module);
  if (size < 21 || size > 177 || (size - 17) % 4 !== 0) {
    throw new Error(`Kích thước QR không hợp lệ (${size})`);
  }
  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      const x = Math.min(img.width - 1, Math.floor(left + (c + 0.5) * module));
      const y = Math.min(img.height - 1, Math.floor(top + (r + 0.5) * module));
      row.push(img.dark(x, y));
    }
    matrix.push(row);
  }
  return matrix;
}
