/**
 * Lấy GOOGLE_SHEETS_REFRESH_TOKEN cho tài khoản Google của quán (chạy một lần).
 *
 *   1. Google Cloud Console → bật "Google Sheets API" + "Google Drive API".
 *   2. Tạo OAuth client loại "Desktop app" → điền GOOGLE_SHEETS_CLIENT_ID / _SECRET vào apps/api/.env.
 *      Google Auth Platform → Audience → "Publish app": ở chế độ Testing chỉ test user đăng nhập được
 *      và refresh token bị thu hồi sau 7 ngày. drive.file là scope không nhạy cảm nên không cần Google duyệt.
 *   3. pnpm --filter api sheets:auth → mở link, đăng nhập tài khoản của quán, bấm Cho phép.
 *   4. Dán refresh token in ra vào GOOGLE_SHEETS_REFRESH_TOKEN rồi khởi động lại API.
 *
 * Scope `drive.file`: app chỉ thấy/sửa file do chính nó tạo, không đọc được file khác trên Drive.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { OAuth2Client } from 'google-auth-library';

const PORT = 53682;
const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

function loadEnv() {
  try {
    for (const line of readFileSync(join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    // không có .env — dùng biến môi trường sẵn có
  }
}

loadEnv();
const id = process.env.GOOGLE_SHEETS_CLIENT_ID;
const secret = process.env.GOOGLE_SHEETS_CLIENT_SECRET;
if (!id || !secret) {
  console.error('Thiếu GOOGLE_SHEETS_CLIENT_ID / GOOGLE_SHEETS_CLIENT_SECRET trong apps/api/.env');
  process.exit(1);
}

const redirectUri = `http://localhost:${PORT}`;
const client = new OAuth2Client(id, secret, redirectUri);
const url = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES });

const server = createServer((req, res) => {
  const code = new URL(req.url ?? '/', redirectUri).searchParams.get('code');
  if (!code) {
    res.writeHead(400).end('Thiếu mã xác thực.');
    return;
  }
  client
    .getToken(code)
    .then(({ tokens }) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Xong! Quay lại terminal để lấy token.');
      if (!tokens.refresh_token) {
        console.error('Google không trả refresh token — gỡ quyền app tại myaccount.google.com/permissions rồi chạy lại.');
      } else {
        console.log(`\nGOOGLE_SHEETS_REFRESH_TOKEN=${tokens.refresh_token}\n`);
      }
      server.close();
    })
    .catch((err: unknown) => {
      res.writeHead(500).end('Lỗi đổi mã xác thực.');
      console.error(err);
      server.close();
    });
});

server.listen(PORT, () => {
  console.log('Mở link sau bằng trình duyệt và đăng nhập tài khoản Google của quán:\n');
  console.log(url);
});
