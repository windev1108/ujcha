import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_NAME = 'UjCha - Thu tiền nhóm';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export type SheetCell = string | number | boolean | null;

export interface SheetRowGroup {
  range: { startIndex: number; endIndex: number };
  collapsed?: boolean;
}

/**
 * Google Sheets trên Drive của quán, đăng nhập bằng refresh token (scope `drive.file`:
 * app chỉ thấy file do chính nó tạo). Không dùng service account vì tài khoản dịch vụ
 * tạo mới không còn dung lượng Drive riêng.
 *
 * Env: GOOGLE_SHEETS_CLIENT_ID, GOOGLE_SHEETS_CLIENT_SECRET, GOOGLE_SHEETS_REFRESH_TOKEN.
 * Lấy token: `pnpm --filter api sheets:auth`. File nằm trong thư mục FOLDER_NAME do app tự tạo
 * (scope drive.file không truy cập được thư mục có sẵn của người dùng).
 */
@Injectable()
export class GoogleSheetsClient {
  private readonly logger = new Logger(GoogleSheetsClient.name);
  private readonly client: OAuth2Client | null;
  private folderId: Promise<string> | null = null;

  constructor(config: ConfigService) {
    const id = config.get<string>('GOOGLE_SHEETS_CLIENT_ID');
    const secret = config.get<string>('GOOGLE_SHEETS_CLIENT_SECRET');
    const refresh = config.get<string>('GOOGLE_SHEETS_REFRESH_TOKEN');
    if (id && secret && refresh) {
      this.client = new OAuth2Client(id, secret);
      this.client.setCredentials({ refresh_token: refresh });
    } else {
      this.client = null;
    }
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  /** Tạo bảng tính, ai có link đều mở được với quyền `role` (không cần đăng nhập Google). */
  async create(
    title: string,
    sheetTitle: string,
    role: 'reader' | 'writer' = 'reader',
    columnCount = 26,
  ): Promise<{ id: string; url: string; sheetId: number }> {
    const created = await this.request<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets: Array<{ properties: { sheetId: number } }>;
    }>({
      url: SHEETS,
      method: 'POST',
      data: {
        properties: { title, locale: 'vi_VN', timeZone: 'Asia/Ho_Chi_Minh' },
        sheets: [{ properties: { sheetId: 0, title: sheetTitle, gridProperties: { rowCount: 200, columnCount } } }],
      },
    });
    const id = created.spreadsheetId;
    try {
      await this.request({
        url: `${DRIVE}/${id}`,
        method: 'PATCH',
        params: { addParents: await this.folder(), removeParents: 'root', fields: 'id' },
      });
    } catch (err) {
      // Chỉ ảnh hưởng chỗ để file trên Drive — bảng vẫn dùng được.
      this.folderId = null;
      this.logger.warn(`Không chuyển được file vào thư mục: ${String(err)}`);
    }
    await this.request({
      url: `${DRIVE}/${id}/permissions`,
      method: 'POST',
      data: { role, type: 'anyone' },
    });
    return { id, url: created.spreadsheetUrl, sheetId: created.sheets[0].properties.sheetId };
  }

  /** Ghi đè toàn bộ dữ liệu sheet (xoá phần dư khi số dòng giảm). */
  async replaceValues(spreadsheetId: string, sheetTitle: string, rows: SheetCell[][]): Promise<void> {
    const range = `'${sheetTitle.replace(/'/g, "''")}'`;
    await this.request({
      url: `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`,
      method: 'POST',
    });
    await this.request({
      url: `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(`${range}!A1`)}`,
      method: 'PUT',
      // RAW: ghi đúng giá trị — USER_ENTERED tự đổi tên kiểu "0123" thành số, đọc lại lệch và bị coi là bảng bị sửa.
      params: { valueInputOption: 'RAW' },
      data: { values: rows.map((r) => r.map((v) => v ?? '')) },
    });
  }

  /** Giá trị thô (ô tick trả về true/false) của một vùng, vd. `Thu tiền!F7:G`. */
  async getValues(
    spreadsheetId: string,
    a1: string,
    render: 'UNFORMATTED_VALUE' | 'FORMULA' = 'UNFORMATTED_VALUE',
  ): Promise<unknown[][]> {
    const [sheet, cells] = a1.split('!');
    const range = `'${sheet.replace(/'/g, "''")}'!${cells}`;
    const res = await this.request<{ values?: unknown[][] }>({
      url: `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
      method: 'GET',
      params: { valueRenderOption: render },
    });
    return res.values ?? [];
  }

  async sheetIds(spreadsheetId: string): Promise<number[]> {
    const res = await this.request<{ sheets: Array<{ properties: { sheetId: number } }> }>({
      url: `${SHEETS}/${spreadsheetId}`,
      method: 'GET',
      params: { fields: 'sheets.properties.sheetId' },
    });
    return res.sheets.map((x) => x.properties.sheetId);
  }

  /** Các nhóm dòng (thu gọn/mở rộng) của một tab. */
  async rowGroups(spreadsheetId: string, gridId: number): Promise<SheetRowGroup[]> {
    const res = await this.request<{
      sheets: Array<{ properties: { sheetId: number }; rowGroups?: SheetRowGroup[] }>;
    }>({
      url: `${SHEETS}/${spreadsheetId}`,
      method: 'GET',
      params: { fields: 'sheets(properties.sheetId,rowGroups(range(startIndex,endIndex),collapsed))' },
    });
    return res.sheets.find((x) => x.properties.sheetId === gridId)?.rowGroups ?? [];
  }

  /** Vùng khoá của một tab, kèm các vùng được mở cho người sửa. */
  async protectedRanges(
    spreadsheetId: string,
    gridId: number,
  ): Promise<Array<{ protectedRangeId: number; unprotectedRanges?: Array<Record<string, number>> }>> {
    const res = await this.request<{
      sheets: Array<{
        properties: { sheetId: number };
        protectedRanges?: Array<{ protectedRangeId: number; unprotectedRanges?: Array<Record<string, number>> }>;
      }>;
    }>({
      url: `${SHEETS}/${spreadsheetId}`,
      method: 'GET',
      params: { fields: 'sheets(properties.sheetId,protectedRanges(protectedRangeId,unprotectedRanges))' },
    });
    return res.sheets.find((x) => x.properties.sheetId === gridId)?.protectedRanges ?? [];
  }

  /**
   * Chuyển file vào thùng rác Drive (Google tự xoá hẳn sau 30 ngày, trong thời gian đó còn khôi phục được).
   * File đã bị xoá tay trước đó thì coi như xong.
   */
  async trash(fileId: string): Promise<void> {
    try {
      await this.request({ url: `${DRIVE}/${fileId}`, method: 'PATCH', data: { trashed: true } });
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) return;
      throw err;
    }
  }

  /** Đổi quyền "ai có link" của file (sửa ↔ chỉ xem). Không đổi gì nếu đã đúng quyền. */
  async setLinkRole(fileId: string, role: 'reader' | 'writer'): Promise<void> {
    const res = await this.request<{ permissions: Array<{ id: string; type: string; role: string }> }>({
      url: `${DRIVE}/${fileId}/permissions`,
      method: 'GET',
      params: { fields: 'permissions(id,type,role)' },
    });
    const anyone = res.permissions.find((p) => p.type === 'anyone');
    if (anyone?.role === role) return;
    if (anyone) {
      await this.request({ url: `${DRIVE}/${fileId}/permissions/${anyone.id}`, method: 'PATCH', data: { role } });
    } else {
      await this.request({ url: `${DRIVE}/${fileId}/permissions`, method: 'POST', data: { role, type: 'anyone' } });
    }
  }

  async batchUpdate(spreadsheetId: string, requests: unknown[]): Promise<void> {
    if (requests.length === 0) return;
    await this.request({
      url: `${SHEETS}/${spreadsheetId}:batchUpdate`,
      method: 'POST',
      data: { requests },
    });
  }

  /** Tìm hoặc tạo thư mục chứa bảng (một lần mỗi tiến trình). */
  private folder(): Promise<string> {
    this.folderId ??= (async () => {
      const found = await this.request<{ files: Array<{ id: string }> }>({
        url: DRIVE,
        method: 'GET',
        params: {
          q: `mimeType='${FOLDER_MIME}' and name='${FOLDER_NAME}' and trashed=false`,
          fields: 'files(id)',
          pageSize: '1',
        },
      });
      if (found.files[0]) return found.files[0].id;
      const created = await this.request<{ id: string }>({
        url: DRIVE,
        method: 'POST',
        params: { fields: 'id' },
        data: { name: FOLDER_NAME, mimeType: FOLDER_MIME },
      });
      return created.id;
    })();
    return this.folderId;
  }

  private async request<T = unknown>(opts: {
    url: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH';
    params?: Record<string, string>;
    data?: unknown;
  }): Promise<T> {
    if (!this.client) {
      throw new ServiceUnavailableException({
        code: 'GROUP_COLLECTION_SHEETS_DISABLED',
        message: 'Quán chưa bật Google Sheets.',
      });
    }
    try {
      const res = await this.client.request<T>(opts);
      return res.data;
    } catch (err) {
      // invalid_grant: token bị thu hồi — app OAuth còn ở chế độ Testing (hết hạn sau 7 ngày)
      // hoặc tài khoản quán đã gỡ quyền. Cần chạy lại `sheets:auth`.
      if (String((err as { message?: string })?.message ?? err).includes('invalid_grant')) {
        this.logger.error('Google refresh token không còn hiệu lực — chạy lại `pnpm --filter api sheets:auth`.');
        throw new ServiceUnavailableException({
          code: 'GROUP_COLLECTION_SHEETS_AUTH_EXPIRED',
          message: 'Kết nối Google Sheets của quán đã hết hạn, vui lòng báo quán.',
        });
      }
      throw err;
    }
  }
}
