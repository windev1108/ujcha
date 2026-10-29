import { deflateSync } from 'node:zlib';
import { qrMatrixFromPng } from './png-qr';

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/** PNG RGBA vẽ ma trận với cỡ module + viền trắng, filter Sub cho mọi dòng để thử phần bỏ filter. */
function renderPng(matrix: boolean[][], modulePx: number, quiet: number): Buffer {
  const side = (matrix.length + quiet * 2) * modulePx;
  const rows: Buffer[] = [];
  for (let y = 0; y < side; y++) {
    const raw = Buffer.alloc(side * 4);
    for (let x = 0; x < side; x++) {
      const r = Math.floor(y / modulePx) - quiet;
      const c = Math.floor(x / modulePx) - quiet;
      const dark = r >= 0 && c >= 0 && r < matrix.length && c < matrix.length && matrix[r][c];
      raw.fill(dark ? 0 : 255, x * 4, x * 4 + 3);
      raw[x * 4 + 3] = 255;
    }
    const sub = Buffer.alloc(raw.length + 1);
    sub[0] = 1;
    for (let i = 0; i < raw.length; i++) sub[i + 1] = (raw[i] - (i >= 4 ? raw[i - 4] : 0)) & 0xff;
    rows.push(sub);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0);
  ihdr.writeUInt32BE(side, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function fakeQr(size: number): boolean[][] {
  const m = Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => (r * 7 + c * 3) % 5 === 0));
  const finder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const ring = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        m[r0 + r][c0 + c] = ring || core;
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  return m;
}

describe('qrMatrixFromPng', () => {
  it.each([
    [21, 4, 4],
    [33, 10, 2],
    [41, 3, 0],
  ])('reads back a %i×%i QR drawn at %ipx per module', (size, px, quiet) => {
    const m = fakeQr(size);
    expect(qrMatrixFromPng(renderPng(m, px, quiet))).toEqual(m);
  });

  it('rejects images that are not a QR code', () => {
    const blank = renderPng([[false]], 10, 0);
    expect(() => qrMatrixFromPng(blank)).toThrow();
  });
});
