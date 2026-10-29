import { writeFileSync } from 'node:fs';
import { buildXlsx } from './xlsx';

/** Đọc lại zip "store" vừa ghi để kiểm tra cấu trúc mà không cần thư viện unzip. */
function readStoredZip(buf: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString('utf8');
    const data = buf.subarray(p + 30 + nameLen, p + 30 + nameLen + size);
    files.set(name, data.toString('utf8'));
    p += 30 + nameLen + size;
  }
  return files;
}

describe('buildXlsx', () => {
  const buf = buildXlsx({
    name: 'Thu tiền',
    columns: [{ header: 'Tên' }, { header: 'Số tiền', format: 'money' }, { header: 'Lúc', format: 'datetime' }],
    rows: [['Huỳnh Vũ & <A>', 25_000, new Date('2026-10-29T03:00:00.000Z')], [], [null, 'Tổng', 25_000]],
  });
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, buf);
  const files = readStoredZip(buf);

  it('contains every part Excel needs', () => {
    expect([...files.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50);
  });

  it('escapes text, formats money and converts dates to Vietnam time', () => {
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('Huỳnh Vũ &amp; &lt;A&gt;');
    expect(sheet).toContain('<c r="B2" s="2"><v>25000</v></c>');
    // 03:00 UTC = 10:00 giờ VN → phần lẻ 10/24
    const serial = Number(/<c r="C2" s="3"><v>([\d.]+)<\/v>/.exec(sheet)![1]);
    expect(serial % 1).toBeCloseTo(10 / 24, 6);
    expect(sheet).toContain('<row r="3"></row>');
  });
});
