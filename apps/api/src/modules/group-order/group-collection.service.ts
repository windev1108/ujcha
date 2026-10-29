import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { GroupCollectionEntryStatus, GroupOrderStatus, OrderStatus, Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { qrOnlyPngUrl } from '../../helper/vietqr';
import { qrMatrixFromPng } from '../../helper/png-qr';
import { buildXlsx } from '../../helper/xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { GroupOrderGateway } from './group-order.gateway';
import { GroupOrderService } from './group-order.service';
import { GoogleSheetsClient, type SheetCell, type SheetRowGroup } from './google-sheets.client';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateEntryCode(): string {
  const bytes = randomBytes(6);
  let out = 'UJ';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

/** Nội dung CK không dấu, ngắn — nhiều app ngân hàng cắt nội dung dài hoặc bỏ dấu. */
function transferContent(code: string, name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .toUpperCase();
  return `${code} ${plain}`.slice(0, 25).trim();
}

const SHEET_TITLE = 'Thu tiền';
/** Dòng dữ liệu đầu tiên (1-based); phía trên là thông tin tài khoản, tổng và tiêu đề cột. */
const SHEET_FIRST_DATA_ROW = 7;
/** Cột "Mã QR" gồm nhiều cột hẹp, mỗi cột = 1 chấm QR (đủ cho mã tới 41×41 + viền). */
const QR_COLS = 45;
const QR_MODULE_PX = 5;
const QR_QUIET = 2;
/** Vị trí cột (0-based). Thành viên chỉ sửa được cột `tick`. */
const SHEET_COL = {
  index: 0,
  name: 1,
  items: 2,
  amount: 3,
  qr: 4,
  content: 4 + QR_COLS,
  tick: 5 + QR_COLS,
  status: 6 + QR_COLS,
  paidAt: 7 + QR_COLS,
} as const;

function colLetter(i: number): string {
  let out = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  }
  return out;
}

const SYNC_DEBOUNCE_MS = 1500;
/** Đặt cố định lúc tạo để định dạng không cần hỏi lại Google id của sheet. */
const COLLECTION_SHEET_GRID_ID = 0;
/** Tab "Mã QR" riêng của bản trước — giờ QR nằm ngay trong dòng của từng người. */
const LEGACY_QR_GRID_ID = 1;
/** Mã QR mở quá lâu thì tự thu gọn, để bảng không còn nhiều mã cùng hiện. */
const QR_OPEN_MAX_MS = 3 * 60 * 1000;

const VN_DATE = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const VN_DATETIME = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "Thu tiền nhóm 29-10-2026 - UJCHA-FE700225" — ngày tạo đơn nhóm + mã đơn. */
export function collectionSheetTitle(groupCreatedAt: Date, paymentCode: string | null): string {
  const day = VN_DATE.format(groupCreatedAt).replace(/\//g, '-');
  return `Thu tiền nhóm ${day}${paymentCode ? ` - ${paymentCode}` : ''}`;
}

/** Giữ bảng thêm vài ngày sau khi thu xong để mọi người kịp xem lại. */
export const SHEET_KEEP_AFTER_DONE_DAYS = 3;
/** Bảng tồn tại tối đa chừng này ngày kể từ khi mở phòng, dù chưa thu đủ. */
export const SHEET_MAX_AGE_DAYS = 30;

/** Lý do dọn bảng (để ghi log), hoặc null nếu chưa đến lúc. */
export function sheetCleanupReason(
  c: {
    createdAt: Date;
    entries: Array<{ status: GroupCollectionEntryStatus; paidAt: Date | null }>;
    groupOrder: { status: GroupOrderStatus; order: { status: OrderStatus } | null };
  },
  now: Date,
  day = 24 * 60 * 60 * 1000,
): string | null {
  if (c.groupOrder.status === GroupOrderStatus.cancelled || c.groupOrder.order?.status === OrderStatus.cancelled) {
    return 'đơn đã huỷ';
  }
  if (now.getTime() - c.createdAt.getTime() >= SHEET_MAX_AGE_DAYS * day) {
    return `quá ${SHEET_MAX_AGE_DAYS} ngày`;
  }
  const done =
    c.entries.length > 0 && c.entries.every((e) => e.status === GroupCollectionEntryStatus.paid);
  if (done) {
    const lastPaid = Math.max(...c.entries.map((e) => e.paidAt?.getTime() ?? 0));
    if (now.getTime() - lastPaid >= SHEET_KEEP_AFTER_DONE_DAYS * day) {
      return `đã thu xong ${SHEET_KEEP_AFTER_DONE_DAYS} ngày`;
    }
  }
  return null;
}

function fail(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

type CollectionWithEntries = Prisma.GroupCollectionGetPayload<{
  include: { entries: { orderBy: { createdAt: 'asc' } } };
}>;

/**
 * Phòng thu tiền cho đơn "chủ trả": thành viên chuyển khoản trả lại chủ nhóm vào tài khoản
 * cá nhân của chủ. Hệ thống không theo dõi được tài khoản cá nhân, nên trạng thái đi theo
 * hai bước: thành viên báo đã chuyển → chủ nhóm xác nhận; cả phòng thấy realtime.
 */
@Injectable()
export class GroupCollectionService {
  private readonly logger = new Logger(GroupCollectionService.name);
  private readonly pendingSync = new Map<string, NodeJS.Timeout>();
  /** Ma trận QR theo URL ảnh — cùng số tiền + nội dung thì không tải lại. */
  private readonly qrCache = new Map<string, boolean[][]>();
  private readonly checkedLegacyTab = new Set<string>();
  /** Lúc thấy nhóm mã QR của một khoản thu bắt đầu mở (theo mã khoản thu). */
  private readonly qrOpenSince = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly groupOrders: GroupOrderService,
    private readonly gateway: GroupOrderGateway,
    private readonly sheets: GoogleSheetsClient,
  ) {}

  async getPayoutProfile(userId: string) {
    const p = await this.prisma.hostPayoutProfile.findUnique({ where: { userId } });
    return p ? { bankCode: p.bankCode, accountNumber: p.accountNumber } : null;
  }

  async get(token: string) {
    // Song song: DB ở xa thì mỗi lượt truy vấn nối tiếp cộng thêm độ trễ cho cả phòng.
    const [go, collection] = await Promise.all([
      this.loadGroup(token),
      this.prisma.groupCollection.findFirst({
        where: { groupOrder: { token } },
        include: { entries: { orderBy: { createdAt: 'asc' } } },
      }),
    ]);
    return this.view(go, collection);
  }

  async open(
    token: string,
    sessionToken: string,
    input: { bankCode: string; accountNumber: string },
  ) {
    const { go, participant } = await this.groupOrders.resolveParticipant(token, sessionToken);
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới mở được phòng thu tiền.',
      });
    }
    if (go.paymentMode !== 'host_pays') {
      fail('GROUP_COLLECTION_HOST_PAYS_ONLY', 'Phòng thu tiền chỉ dùng cho đơn chủ nhóm trả.');
    }
    const order = go.orderId
      ? await this.prisma.order.findUnique({ where: { id: go.orderId }, select: { status: true } })
      : null;
    if (!order || order.status === OrderStatus.cancelled || go.status === GroupOrderStatus.cancelled) {
      fail('GROUP_COLLECTION_ORDER_REQUIRED', 'Đặt đơn thành công rồi mới thu tiền được.');
    }
    const bankCode = input.bankCode.trim();
    const accountNumber = input.accountNumber.replace(/\s+/g, '');
    if (!bankCode) fail('GROUP_COLLECTION_BANK_REQUIRED', 'Vui lòng chọn ngân hàng.');
    if (!/^[0-9A-Za-z]{4,30}$/.test(accountNumber)) {
      fail('GROUP_COLLECTION_ACCOUNT_INVALID', 'Số tài khoản không hợp lệ.');
    }

    const host = await this.prisma.user.findUnique({
      where: { id: go.hostUserId },
      select: { name: true },
    });
    const accountName = host?.name ?? '';

    await this.prisma.$transaction([
      this.prisma.hostPayoutProfile.upsert({
        where: { userId: go.hostUserId },
        create: { userId: go.hostUserId, bankCode, accountNumber },
        update: { bankCode, accountNumber },
      }),
      this.prisma.groupCollection.upsert({
        where: { groupOrderId: go.id },
        create: {
          groupOrderId: go.id,
          hostUserId: go.hostUserId,
          bankCode,
          accountNumber,
          accountName,
        },
        update: { bankCode, accountNumber, accountName },
      }),
    ]);
    await this.syncEntries(token);
    if (this.sheets.enabled) {
      try {
        await this.ensureSheet(token, true);
      } catch (err) {
        // Phòng thu tiền vẫn dùng được; chủ nhóm bấm tạo lại bảng sau.
        this.logger.warn(`Tạo Google Sheet thất bại (${token}): ${String(err)}`);
      }
    }
    return this.broadcast(token);
  }

  /**
   * Đồng bộ số tiền từng người theo bảng giá hiện tại (vd. chủ vừa bật/tắt chia sẻ giảm giá).
   * Khoản đã thanh toán giữ nguyên số tiền đã thu.
   */
  async syncEntries(token: string): Promise<boolean> {
    const go = await this.loadGroup(token);
    const collection = await this.prisma.groupCollection.findUnique({
      where: { groupOrderId: go.id },
      include: { entries: true },
    });
    if (!collection) return false;
    const state = await this.groupOrders.fetchSerializedState(token);
    if (!state) return false;

    const byParticipant = new Map(collection.entries.map((e) => [e.participantId, e]));
    for (const p of state.participants) {
      if (p.isHost) continue;
      const amount = Math.max(0, Math.round(p.contribution));
      const existing = byParticipant.get(p.id);
      if (existing) {
        if (existing.status === GroupCollectionEntryStatus.paid) continue;
        if (Number(existing.amount) !== amount || existing.name !== p.name) {
          await this.prisma.groupCollectionEntry.update({
            where: { id: existing.id },
            data: { amount: new Prisma.Decimal(amount), name: p.name },
          });
        }
        continue;
      }
      if (amount <= 0) continue;
      await this.createEntry(collection.id, p.id, p.name, amount);
    }
    return true;
  }

  /** Ai có link phòng cũng báo được — chủ nhóm vẫn là người xác nhận cuối. */
  async claim(token: string, entryId: string) {
    const res = await this.prisma.groupCollectionEntry.updateMany({
      where: {
        id: entryId,
        status: GroupCollectionEntryStatus.pending,
        collection: { groupOrder: { token } },
      },
      data: { status: GroupCollectionEntryStatus.claimed, claimedAt: new Date() },
    });
    if (res.count === 0) {
      // Đã báo/đã nhận rồi thì coi như thành công; chỉ báo lỗi khi khoản thu không tồn tại.
      const go = await this.loadGroup(token);
      await this.loadEntry(go.id, entryId);
    }
    return this.broadcast(token);
  }

  async confirm(token: string, sessionToken: string, entryId: string, paid: boolean) {
    const { go, participant } = await this.groupOrders.resolveParticipant(token, sessionToken);
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới xác nhận được.',
      });
    }
    const entry = await this.loadEntry(go.id, entryId);
    await this.prisma.groupCollectionEntry.update({
      where: { id: entry.id },
      data: paid
        ? {
            status: GroupCollectionEntryStatus.paid,
            paidAt: new Date(),
            paidAmount: entry.amount,
          }
        : {
            status: GroupCollectionEntryStatus.pending,
            paidAt: null,
            claimedAt: null,
            paidAmount: new Prisma.Decimal(0),
          },
    });
    return this.broadcast(token);
  }

  /**
   * Chủ nhóm xoá phòng thu tiền: bảng Google Sheet vào thùng rác Drive (link công khai có số tài
   * khoản, không để lại), rồi xoá phòng cùng các khoản thu. Muốn thu lại thì mở phòng mới.
   */
  async remove(token: string, sessionToken: string) {
    const { go, participant } = await this.groupOrders.resolveParticipant(token, sessionToken);
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới xoá được phòng thu tiền.',
      });
    }
    const collection = await this.prisma.groupCollection.findUnique({
      where: { groupOrderId: go.id },
      select: { id: true, sheetId: true, entries: { select: { code: true } } },
    });
    if (!collection) return this.broadcast(token);

    const pending = this.pendingSync.get(token);
    if (pending) {
      clearTimeout(pending);
      this.pendingSync.delete(token);
    }
    // Xoá bảng trước: lỗi thì dừng để chủ nhóm thử lại, không để sót bảng công khai không ai quản lý.
    if (collection.sheetId) await this.sheets.trash(collection.sheetId);
    await this.prisma.groupCollection.delete({ where: { id: collection.id } });
    for (const e of collection.entries) this.qrOpenSince.delete(e.code);
    this.checkedLegacyTab.delete(collection.sheetId ?? '');
    return this.broadcast(token);
  }

  /** Chủ nhóm tạo lại bảng (nếu lần tự tạo lỗi) hoặc bật/tắt cột mã QR. */
  async publishSheet(token: string, sessionToken: string, withQr: boolean) {
    const { participant } = await this.groupOrders.resolveParticipant(token, sessionToken);
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới tạo được bảng theo dõi.',
      });
    }
    if (!this.sheets.enabled) {
      fail('GROUP_COLLECTION_SHEETS_DISABLED', 'Quán chưa bật Google Sheets.');
    }
    await this.ensureSheet(token, withQr);
    return this.broadcast(token);
  }

  /**
   * Google Sheet gửi cả nhóm: ai có link đều sửa được, nhưng cả trang bị khoá trừ cột
   * "Đã chuyển" — thành viên chuyển khoản xong tự tick, không đụng được số tiền.
   */
  private async ensureSheet(token: string, withQr: boolean) {
    const go = await this.loadGroup(token);
    const collection = await this.prisma.groupCollection.findUnique({ where: { groupOrderId: go.id } });
    if (!collection) {
      throw new NotFoundException({ code: 'GROUP_COLLECTION_NOT_FOUND', message: 'Chưa mở phòng thu tiền.' });
    }
    if (!collection.sheetId) {
      const sheet = await this.sheets.create(
        collectionSheetTitle(go.createdAt, go.order?.paymentCode ?? null),
        SHEET_TITLE,
        'writer',
        SHEET_COL.paidAt + 1,
      );
      await this.sheets.batchUpdate(sheet.id, [
        {
          addProtectedRange: {
            protectedRange: {
              range: { sheetId: COLLECTION_SHEET_GRID_ID },
              unprotectedRanges: [
                {
                  sheetId: COLLECTION_SHEET_GRID_ID,
                  startRowIndex: SHEET_FIRST_DATA_ROW - 1,
                  startColumnIndex: SHEET_COL.tick,
                  endColumnIndex: SHEET_COL.tick + 1,
                },
              ],
              description: 'Chỉ cột "Đã chuyển" được sửa',
              warningOnly: false,
            },
          },
        },
      ]);
      await this.prisma.groupCollection.update({
        where: { id: collection.id },
        data: { sheetId: sheet.id, sheetUrl: sheet.url, sheetWithQr: withQr, sheetDeletedAt: null },
      });
    } else if (collection.sheetWithQr !== withQr) {
      await this.prisma.groupCollection.update({
        where: { id: collection.id },
        data: { sheetWithQr: withQr },
      });
    }
    await this.syncSheetNow(token);
  }

  async exportXlsx(token: string, sessionToken: string): Promise<{ buffer: Buffer; filename: string }> {
    const { go, participant } = await this.groupOrders.resolveParticipant(token, sessionToken);
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới tải được bảng thu tiền.',
      });
    }
    const collection = await this.loadCollection(go.id);
    if (!collection) {
      throw new NotFoundException({ code: 'GROUP_COLLECTION_NOT_FOUND', message: 'Chưa mở phòng thu tiền.' });
    }

    const statusLabel: Record<GroupCollectionEntryStatus, string> = {
      pending: 'Chưa chuyển',
      claimed: 'Chờ xác nhận',
      paid: 'Đã nhận',
    };
    const total = collection.entries.reduce((s, e) => s + Number(e.amount), 0);
    const collected = collection.entries
      .filter((e) => e.status === GroupCollectionEntryStatus.paid)
      .reduce((s, e) => s + Number(e.paidAmount), 0);
    const buffer = buildXlsx({
      name: 'Thu tiền',
      columns: [
        { header: 'STT', width: 6 },
        { header: 'Thành viên', width: 24 },
        { header: 'Số tiền (đ)', width: 14, format: 'money' },
        { header: 'Trạng thái', width: 16 },
        { header: 'Nội dung chuyển khoản', width: 28 },
        { header: 'Báo đã chuyển lúc', width: 20, format: 'datetime' },
        { header: 'Chủ nhóm xác nhận lúc', width: 22, format: 'datetime' },
      ],
      rows: [
        ...collection.entries.map((e, i) => [
          i + 1,
          e.name,
          Number(e.amount),
          statusLabel[e.status],
          transferContent(e.code, e.name),
          e.claimedAt,
          e.paidAt,
        ]),
        [],
        [null, 'Tổng cần thu', total],
        [null, 'Đã nhận', collected],
        [null, 'Còn lại', total - collected],
      ],
    });
    return { buffer, filename: `thu-tien-nhom-${go.token}.xlsx` };
  }

  private async broadcast(token: string) {
    const view = await this.get(token);
    this.gateway.broadcastCollection(token, view);
    if (view.collection?.sheetUrl) this.scheduleSheetSync(token);
    return view;
  }

  /** Gộp các thay đổi dồn dập (nhiều người bấm cùng lúc) thành một lần ghi — Sheets giới hạn số lần ghi/phút. */
  private scheduleSheetSync(token: string) {
    const prev = this.pendingSync.get(token);
    if (prev) clearTimeout(prev);
    this.pendingSync.set(
      token,
      setTimeout(() => {
        this.pendingSync.delete(token);
        void this.syncSheetNow(token).catch((err: unknown) =>
          this.logger.warn(`Đồng bộ Google Sheet thất bại (${token}): ${String(err)}`),
        );
      }, SYNC_DEBOUNCE_MS),
    );
  }

/**
   * Đọc bảng: lấy ô "Đã chuyển" thành viên tick và phát hiện ô khác bị sửa.
   * Dòng được nhận theo nội dung chuyển khoản (không theo vị trí) vì mỗi người chiếm số dòng
   * khác nhau (dòng có mã QR cao hơn). Google không áp vùng khoá lên người sửa ẩn danh qua link,
   * nên bảng có thể bị đổi — khi đó trả `tampered` để ghi đè lại từ DB.
   */
  private async pullTicks(c: CollectionWithEntries): Promise<{
    changed: boolean;
    tampered: boolean;
    groups: SheetRowGroup[];
    open: Map<string, SheetRowGroup>;
  }> {
    const open = new Map<string, SheetRowGroup>();
    if (!c.sheetId) return { changed: false, tampered: false, groups: [], open };
    const [rows, groups] = await Promise.all([
      this.sheets.getValues(c.sheetId, `${SHEET_TITLE}!A${SHEET_FIRST_DATA_ROW}:${colLetter(SHEET_COL.paidAt)}`, 'FORMULA'),
      this.sheets.rowGroups(c.sheetId, COLLECTION_SHEET_GRID_ID),
    ]);
    const byContent = new Map(c.entries.map((e) => [transferContent(e.code, e.name), e]));
    const ticked = new Map<string, boolean>();
    let tampered = false;
    for (const row of rows) {
      const content = row[SHEET_COL.content];
      const filled = row.some((v) => v !== '' && v !== null && v !== undefined && v !== false);
      if (typeof content !== 'string' || content === '') {
        // Dòng phụ của khối mã QR chỉ có ô trống — có chữ ở đây là bị chèn thêm.
        if (filled) tampered = true;
        continue;
      }
      const e = byContent.get(content);
      if (!e || ticked.has(e.code)) {
        tampered = true;
        continue;
      }
      ticked.set(e.code, row[SHEET_COL.tick] === true);
      if (
        row[SHEET_COL.name] !== e.name ||
        Number(row[SHEET_COL.amount]) !== Number(e.amount) ||
        row[SHEET_COL.status] !== (e.status === GroupCollectionEntryStatus.paid)
      ) {
        tampered = true;
      }
    }
    if (ticked.size !== c.entries.length) tampered = true;

    // Nhóm mã QR nằm ngay dưới dòng tên → dòng trước nhóm cho biết của ai.
    for (const g of groups) {
      if (g.collapsed) continue;
      const content = rows[g.range.startIndex - 1 - (SHEET_FIRST_DATA_ROW - 1)]?.[SHEET_COL.content];
      const e = typeof content === 'string' ? byContent.get(content) : undefined;
      if (e) open.set(e.code, g);
    }

    let changed = false;
    for (const e of c.entries) {
      const tick = ticked.get(e.code);
      if (tick === undefined || e.status === GroupCollectionEntryStatus.paid) continue;
      // Chỉ nhận thay đổi do thành viên tick trên bảng: ô vẫn bằng giá trị hệ thống ghi lần trước thì
      // trạng thái trong app (vd. vừa bấm "Tôi đã chuyển khoản") là mới hơn, không được kéo ngược lại.
      // Bảng cũ chưa có sheetTick: chỉ nhận chiều tick (an toàn), không tự bỏ báo đã chuyển.
      const editedOnSheet = e.sheetTick === null ? tick : tick !== e.sheetTick;
      if (!editedOnSheet) continue;
      if (tick && e.status === GroupCollectionEntryStatus.pending) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.pending },
          data: { status: GroupCollectionEntryStatus.claimed, claimedAt: new Date(), sheetTick: true },
        });
        changed = true;
      } else if (!tick && e.status === GroupCollectionEntryStatus.claimed) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.claimed },
          data: { status: GroupCollectionEntryStatus.pending, claimedAt: null, sheetTick: false },
        });
        changed = true;
      }
    }
    return { changed, tampered, groups, open };
  }

  /**
   * Dọn bảng Google Sheets khỏi Drive (vào thùng rác) — bảng công khai chứa số tài khoản chủ nhóm
   * nên không để mãi. Dữ liệu thu tiền vẫn ở DB, phòng thu tiền vẫn xem được.
   * - Thu xong: mọi người đã được xác nhận và đã qua SHEET_KEEP_AFTER_DONE_DAYS ngày.
   * - Quá hạn: SHEET_MAX_AGE_DAYS ngày kể từ khi mở phòng, dù chưa thu đủ.
   * - Đơn hoặc nhóm bị huỷ.
   * Chạy mỗi giờ để đơn huỷ được dọn sớm; các điều kiện còn lại tính theo ngày nên chạy lặp không sao.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async cleanupSheets(now = new Date()) {
    if (!this.sheets.enabled) return;
    const candidates = await this.prisma.groupCollection.findMany({
      where: { sheetId: { not: null } },
      select: {
        id: true,
        sheetId: true,
        createdAt: true,
        entries: { select: { status: true, paidAt: true } },
        groupOrder: { select: { token: true, status: true, order: { select: { status: true } } } },
      },
    });
    const day = 24 * 60 * 60 * 1000;
    for (const c of candidates) {
      const reason = sheetCleanupReason(c, now, day);
      if (!reason) continue;
      try {
        await this.sheets.trash(c.sheetId!);
        await this.prisma.groupCollection.update({
          where: { id: c.id },
          data: { sheetId: null, sheetUrl: null, sheetDeletedAt: now },
        });
        this.logger.log(`Đã dọn Google Sheet thu tiền (${c.groupOrder.token}): ${reason}`);
        this.gateway.broadcastCollection(c.groupOrder.token, await this.get(c.groupOrder.token));
      } catch (err) {
        this.logger.warn(`Dọn Google Sheet thất bại (${c.groupOrder.token}): ${String(err)}`);
      }
    }
  }

  /**
   * Google không báo khi có người tick — quét các sheet còn người chưa trả mỗi phút.
   * Chỉ phòng mở trong 7 ngày gần đây để không gọi Google mãi cho nhóm đã xong.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async pollSheetTicks() {
    if (!this.sheets.enabled) return;
    const active = await this.prisma.groupCollection.findMany({
      where: {
        sheetId: { not: null },
        createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } },
      },
      include: { entries: { orderBy: { createdAt: 'asc' } }, groupOrder: { select: { token: true } } },
    });
    for (const c of active) {
      try {
        const { changed, tampered, open } = await this.pullTicks(c);
        if (changed) await this.broadcast(c.groupOrder.token);
        else if (tampered) {
          this.logger.warn(`Bảng thu tiền bị sửa ngoài cột "Tôi đã chuyển" — ghi đè lại (${c.groupOrder.token}).`);
          this.scheduleSheetSync(c.groupOrder.token);
        } else {
          await this.collapseStaleQr(c, open);
        }
      } catch (err) {
        this.logger.warn(`Đọc Google Sheet thất bại (${c.groupOrder.token}): ${String(err)}`);
      }
    }
  }

  /** Thu gọn mã QR đã mở quá QR_OPEN_MAX_MS — trạng thái mở/gọn của Google Sheets là chung cho mọi người xem. */
  private async collapseStaleQr(c: CollectionWithEntries, open: Map<string, SheetRowGroup>, now = Date.now()) {
    for (const e of c.entries) if (!open.has(e.code)) this.qrOpenSince.delete(e.code);
    const stale: SheetRowGroup[] = [];
    for (const [code, g] of open) {
      const since = this.qrOpenSince.get(code);
      if (since === undefined) this.qrOpenSince.set(code, now);
      else if (now - since >= QR_OPEN_MAX_MS) {
        stale.push(g);
        this.qrOpenSince.delete(code);
      }
    }
    if (stale.length === 0 || !c.sheetId) return;
    await this.sheets.batchUpdate(
      c.sheetId,
      stale.map((g) => ({
        updateDimensionGroup: {
          dimensionGroup: {
            range: { sheetId: COLLECTION_SHEET_GRID_ID, dimension: 'ROWS', ...g.range },
            depth: 1,
            collapsed: true,
          },
          fields: 'collapsed',
        },
      })),
    );
  }

  /**
   * Mỗi người 1 dòng thông tin; ai còn chưa chuyển có thêm nhóm dòng vẽ mã QR ngay bên dưới,
   * mặc định thu gọn — bấm dấu + ở lề trái dòng của mình mới hiện, để màn hình không có nhiều mã cùng lúc
   * (camera dễ quét nhầm mã người khác).
   */
  private async syncSheetNow(token: string) {
    const go = await this.loadGroup(token);
    let c = await this.loadCollection(go.id);
    if (!c?.sheetId) return;
    const fileId = c.sheetId;
    // Đọc tick mới nhất trước khi ghi đè, để không xoá mất ô thành viên vừa tick.
    const pulled = await this.pullTicks(c);
    if (pulled.changed) {
      c = (await this.loadCollection(go.id))!;
      this.gateway.broadcastCollection(token, this.view(go, c));
    }
    await this.dropLegacyQrTab(fileId);

    const items = await this.itemsByParticipant(c.entries.map((e) => e.participantId));
    const total = c.entries.reduce((s, e) => s + Number(e.amount), 0);
    const paid = c.entries.filter((e) => e.status === GroupCollectionEntryStatus.paid);
    const collected = paid.reduce((s, e) => s + Number(e.paidAmount), 0);
    const fmt = (d: Date | null) => (d ? VN_DATETIME.format(d) : '');

    const blocks: Array<{ e: (typeof c.entries)[number]; row: number; matrix: boolean[][] | null }> = [];
    let cursor = SHEET_FIRST_DATA_ROW - 1;
    for (const e of c.entries) {
      const owes = c.sheetWithQr && e.status === GroupCollectionEntryStatus.pending;
      const matrix = owes
        ? await this.qrMatrix(
            qrOnlyPngUrl(c.bankCode, c.accountNumber, Number(e.amount), transferContent(e.code, e.name)),
          )
        : null;
      const usable = matrix && matrix.length + QR_QUIET * 2 <= QR_COLS ? matrix : null;
      blocks.push({ e, row: cursor, matrix: usable });
      cursor += 1 + (usable ? usable.length + QR_QUIET * 2 : 0);
    }
    const rowCount = Math.max(200, cursor + 20);

    const header: SheetCell[] = [];
    header[SHEET_COL.index] = 'STT';
    header[SHEET_COL.name] = 'Thành viên';
    header[SHEET_COL.items] = 'Món';
    header[SHEET_COL.amount] = 'Số tiền';
    header[SHEET_COL.qr] = c.sheetWithQr ? 'Mã QR' : '';
    header[SHEET_COL.content] = 'Nội dung chuyển khoản';
    header[SHEET_COL.tick] = 'Tôi đã chuyển';
    header[SHEET_COL.status] = 'Chủ nhóm đã nhận';
    header[SHEET_COL.paidAt] = 'Chủ nhóm nhận lúc';

    const rows: SheetCell[][] = [
      [`Thu tiền đơn nhóm ${go.order?.paymentCode ?? ''}`.trim()],
      // Nhãn ở cột B: cột A là STT nên rất hẹp.
      [null, 'Chuyển khoản vào', `${c.bankCode} · ${c.accountNumber} · ${c.accountName}`],
      [null, 'Đã nhận', collected, `${paid.length}/${c.entries.length} người`],
      [null, 'Còn lại', total - collected],
      [
        null,
        'Cách trả',
        c.sheetWithQr
          ? 'Bấm dấu + ở lề trái (cạnh số thứ tự dòng) của dòng tên bạn để mở mã QR, quét bằng app ngân hàng. Chuyển xong tick "Tôi đã chuyển". Chủ nhóm nhận được tiền sẽ tự hiện "Chủ nhóm đã nhận".'
          : 'Chuyển khoản theo nội dung ở dòng của bạn, xong thì tick "Tôi đã chuyển". Chủ nhóm nhận được tiền sẽ tự hiện "Chủ nhóm đã nhận".',
      ],
      header,
    ];
    blocks.forEach(({ e, matrix }, i) => {
      const row: SheetCell[] = [];
      row[SHEET_COL.index] = i + 1;
      row[SHEET_COL.name] = e.name;
      row[SHEET_COL.items] = items.get(e.participantId) ?? '';
      row[SHEET_COL.amount] = Number(e.amount);
      row[SHEET_COL.qr] = matrix ? '◀ Bấm dấu + bên trái để mở QR' : '';
      row[SHEET_COL.content] = transferContent(e.code, e.name);
      row[SHEET_COL.tick] = e.status !== GroupCollectionEntryStatus.pending;
      row[SHEET_COL.status] = e.status === GroupCollectionEntryStatus.paid;
      row[SHEET_COL.paidAt] = fmt(e.paidAt);
      rows.push(row, ...Array.from({ length: matrix ? matrix.length + QR_QUIET * 2 : 0 }, () => []));
    });
    await this.sheets.replaceValues(fileId, SHEET_TITLE, rows);

    const sheetId = COLLECTION_SHEET_GRID_ID;
    const first = SHEET_FIRST_DATA_ROW - 1;
    const lastCol = SHEET_COL.paidAt + 1;
    const white = { red: 1, green: 1, blue: 1 };
    const black = { red: 0, green: 0, blue: 0 };
    const bg: Record<GroupCollectionEntryStatus, { red: number; green: number; blue: number }> = {
      pending: { red: 1, green: 0.97, blue: 0.9 },
      claimed: { red: 0.9, green: 0.95, blue: 1 },
      paid: { red: 0.91, green: 0.97, blue: 0.92 },
    };
    const col = (index: number) => ({ startColumnIndex: index, endColumnIndex: index + 1 });
    const qrCols = { startColumnIndex: SHEET_COL.qr, endColumnIndex: SHEET_COL.qr + QR_COLS };
    const widths: Array<[number, number]> = [
      [SHEET_COL.index, 44],
      [SHEET_COL.name, 150],
      [SHEET_COL.items, 280],
      [SHEET_COL.amount, 100],
      [SHEET_COL.content, 190],
      [SHEET_COL.tick, 110],
      [SHEET_COL.status, 140],
      [SHEET_COL.paidAt, 160],
    ];
    const line = { style: 'SOLID', color: { red: 0.85, green: 0.85, blue: 0.85 } };
    const rowsRange = (startRowIndex: number, endRowIndex: number) => ({
      sheetId,
      startRowIndex,
      endRowIndex,
      startColumnIndex: 0,
      endColumnIndex: lastCol,
    });

    const requests: unknown[] = [
      // Bố cục dòng đổi theo ai còn nợ → bỏ nhóm cũ rồi dựng lại.
      ...pulled.groups.map((g) => ({
        deleteDimensionGroup: {
          range: { sheetId, dimension: 'ROWS', startIndex: g.range.startIndex, endIndex: g.range.endIndex },
        },
      })),
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            // Nút + nằm ở lề trái dòng tên ngay trên mã QR. Ẩn lưới: đường lưới chạy xuyên mã làm app ngân hàng khó quét.
            gridProperties: {
              frozenRowCount: first,
              rowCount,
              columnCount: lastCol,
              hideGridlines: true,
              rowGroupControlAfter: false,
            },
          },
          fields: 'gridProperties(frozenRowCount,rowCount,columnCount,hideGridlines,rowGroupControlAfter)',
        },
      },
      { unmergeCells: { range: { sheetId, startRowIndex: first - 1, endRowIndex: rowCount } } },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: first, endRowIndex: rowCount },
          cell: {},
          fields: 'userEnteredFormat,dataValidation',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId, dimension: 'ROWS', startIndex: first, endIndex: rowCount },
          properties: { pixelSize: 24, hiddenByUser: false },
          fields: 'pixelSize,hiddenByUser',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 13 } } },
          fields: 'userEnteredFormat.textFormat',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: first - 1, endRowIndex: first },
          cell: {
            userEnteredFormat: {
              textFormat: { bold: true, foregroundColor: white },
              backgroundColor: { red: 0.1, green: 0.235, blue: 0.204 },
              wrapStrategy: 'WRAP',
              verticalAlignment: 'MIDDLE',
            },
          },
          fields: 'userEnteredFormat(textFormat,backgroundColor,wrapStrategy,verticalAlignment)',
        },
      },
      { mergeCells: { range: { sheetId, startRowIndex: first - 1, endRowIndex: first, ...qrCols }, mergeType: 'MERGE_ALL' } },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 2, endRowIndex: 4, ...col(2) },
          cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' } } },
          fields: 'userEnteredFormat.numberFormat',
        },
      },
      ...widths.map(([i, px]) => ({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      })),
      {
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: SHEET_COL.qr, endIndex: SHEET_COL.qr + QR_COLS },
          properties: { pixelSize: QR_MODULE_PX, hiddenByUser: !c.sheetWithQr },
          fields: 'pixelSize,hiddenByUser',
        },
      },
      { updateBorders: { range: rowsRange(first - 1, first), top: line, bottom: line, left: line, right: line } },
    ];

    for (const { e, row, matrix } of blocks) {
      requests.push(
        {
          repeatCell: {
            range: rowsRange(row, row + 1),
            cell: { userEnteredFormat: { backgroundColor: bg[e.status], verticalAlignment: 'MIDDLE', wrapStrategy: 'CLIP' } },
            fields: 'userEnteredFormat(backgroundColor,verticalAlignment,wrapStrategy)',
          },
        },
        {
          updateBorders: {
            range: rowsRange(row, row + 1),
            top: line,
            bottom: line,
            left: line,
            right: line,
            innerVertical: line,
          },
        },
        {
          repeatCell: {
            range: { sheetId, startRowIndex: row, endRowIndex: row + 1, ...col(SHEET_COL.amount) },
            cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' } } },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
        // Hai cột trạng thái đều là ô tick: "Tôi đã chuyển" thành viên tick, "Chủ nhóm đã nhận" hệ thống điền (khoá).
        ...[SHEET_COL.tick, SHEET_COL.status].flatMap((ci) => [
          {
            setDataValidation: {
              range: { sheetId, startRowIndex: row, endRowIndex: row + 1, ...col(ci) },
              rule: { condition: { type: 'BOOLEAN' }, strict: true },
            },
          },
          {
            repeatCell: {
              range: { sheetId, startRowIndex: row, endRowIndex: row + 1, ...col(ci) },
              cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } },
              fields: 'userEnteredFormat.horizontalAlignment',
            },
          },
        ]),
        { mergeCells: { range: { sheetId, startRowIndex: row, endRowIndex: row + 1, ...qrCols }, mergeType: 'MERGE_ALL' } },
      );
      if (!matrix) continue;

      const size = matrix.length + QR_QUIET * 2;
      const start = row + 1;
      const end = start + size;
      const groupRange = { sheetId, dimension: 'ROWS', startIndex: start, endIndex: end };
      const dark = (r: number, cc: number) => {
        const mr = r - QR_QUIET;
        const mc = cc - QR_QUIET;
        return mr >= 0 && mc >= 0 && mr < matrix.length && mc < matrix.length && matrix[mr][mc];
      };
      requests.push(
        {
          repeatCell: {
            range: { sheetId, startRowIndex: row, endRowIndex: row + 1, ...qrCols },
            cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 0.1, green: 0.235, blue: 0.204 } } } },
            fields: 'userEnteredFormat.textFormat',
          },
        },
        {
          updateDimensionProperties: {
            range: groupRange,
            properties: { pixelSize: QR_MODULE_PX },
            fields: 'pixelSize',
          },
        },
        {
          updateCells: {
            start: { sheetId, rowIndex: start, columnIndex: SHEET_COL.qr },
            rows: Array.from({ length: size }, (_, r) => ({
              values: Array.from({ length: QR_COLS }, (_, cc) => ({
                userEnteredFormat: { backgroundColor: dark(r, cc) ? black : white },
              })),
            })),
            fields: 'userEnteredFormat.backgroundColor',
          },
        },
        { updateBorders: { range: rowsRange(start, end), bottom: line, left: line, right: line } },
        { addDimensionGroup: { range: groupRange } },
        {
          // Giữ mở nếu người đó đang mở dở; còn lại thu gọn.
          updateDimensionGroup: {
            dimensionGroup: { range: groupRange, depth: 1, collapsed: !pulled.open.has(e.code) },
            fields: 'collapsed',
          },
        },
      );
    }
    await this.sheets.batchUpdate(fileId, requests);

    // Nhớ giá trị ô tick vừa ghi — lần đọc sau chỉ coi là thành viên tick khi ô khác giá trị này.
    for (const value of [true, false]) {
      const ids = c.entries
        .filter((e) => (e.status !== GroupCollectionEntryStatus.pending) === value && e.sheetTick !== value)
        .map((e) => e.id);
      if (ids.length > 0) {
        await this.prisma.groupCollectionEntry.updateMany({ where: { id: { in: ids } }, data: { sheetTick: value } });
      }
    }
  }

  private async qrMatrix(url: string): Promise<boolean[][] | null> {
    const cached = this.qrCache.get(url);
    if (cached) return cached;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const matrix = qrMatrixFromPng(Buffer.from(await res.arrayBuffer()));
      if (this.qrCache.size > 500) this.qrCache.clear();
      this.qrCache.set(url, matrix);
      return matrix;
    } catch (err) {
      this.logger.warn(`Không tạo được mã QR cho bảng: ${String(err)}`);
      return null;
    }
  }

  /**
   * Bảng tạo từ bố cục trước: bỏ tab "Mã QR" riêng, và dời vùng được tick tới đúng cột "Đã chuyển"
   * hiện tại (bản dùng link QR để cột tick ở G) — không thì người đăng nhập Google không tick được.
   */
  private async dropLegacyQrTab(fileId: string) {
    if (this.checkedLegacyTab.has(fileId)) return;
    const ids = await this.sheets.sheetIds(fileId);
    const requests: unknown[] = [];
    if (ids.includes(LEGACY_QR_GRID_ID)) {
      requests.push({ deleteSheet: { sheetId: LEGACY_QR_GRID_ID } });
    }
    const tickRange = {
      sheetId: COLLECTION_SHEET_GRID_ID,
      startRowIndex: SHEET_FIRST_DATA_ROW - 1,
      startColumnIndex: SHEET_COL.tick,
      endColumnIndex: SHEET_COL.tick + 1,
    };
    for (const p of await this.sheets.protectedRanges(fileId, COLLECTION_SHEET_GRID_ID)) {
      const open = p.unprotectedRanges ?? [];
      if (open.length === 1 && open[0].startColumnIndex === SHEET_COL.tick) continue;
      requests.push({
        updateProtectedRange: {
          protectedRange: { protectedRangeId: p.protectedRangeId, unprotectedRanges: [tickRange] },
          fields: 'unprotectedRanges',
        },
      });
    }
    if (requests.length > 0) await this.sheets.batchUpdate(fileId, requests);
    this.checkedLegacyTab.add(fileId);
  }

  /** "2× Cacao Kem Muối, 1× Cà Phê Bơ" — chỉ tên món, không kèm tuỳ chọn, để mỗi người gọn một dòng. */
  private async itemsByParticipant(participantIds: string[]): Promise<Map<string, string>> {
    if (participantIds.length === 0) return new Map();
    const items = await this.prisma.groupOrderParticipantItem.findMany({
      where: { participantId: { in: participantIds } },
      select: { participantId: true, quantity: true, product: { select: { name: true } } },
    });
    const out = new Map<string, string>();
    for (const it of items) {
      const name = `${it.quantity}× ${it.product.name.trim()}`;
      const prev = out.get(it.participantId);
      out.set(it.participantId, prev ? `${prev}, ${name}` : name);
    }
    return out;
  }



  private async createEntry(collectionId: string, participantId: string, name: string, amount: number) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.groupCollectionEntry.create({
          data: {
            collectionId,
            participantId,
            name,
            amount: new Prisma.Decimal(amount),
            code: generateEntryCode(),
          },
        });
      } catch (err) {
        const clash =
          err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
        if (!clash || attempt === 4) throw err;
      }
    }
  }

  private async loadGroup(token: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      select: {
        id: true,
        token: true,
        status: true,
        paymentMode: true,
        orderId: true,
        hostUserId: true,
        createdAt: true,
        order: { select: { paymentCode: true, status: true } },
      },
    });
    if (!go) {
      throw new NotFoundException({ code: 'GROUP_ORDER_NOT_FOUND', message: 'Không tìm thấy đơn nhóm.' });
    }
    return go;
  }

  private loadCollection(groupOrderId: string): Promise<CollectionWithEntries | null> {
    return this.prisma.groupCollection.findUnique({
      where: { groupOrderId },
      include: { entries: { orderBy: { createdAt: 'asc' } } },
    });
  }

  private async loadEntry(groupOrderId: string, entryId: string) {
    const entry = await this.prisma.groupCollectionEntry.findFirst({
      where: { id: entryId, collection: { groupOrderId } },
    });
    if (!entry) {
      throw new NotFoundException({ code: 'GROUP_COLLECTION_ENTRY_NOT_FOUND', message: 'Không tìm thấy khoản thu.' });
    }
    return entry;
  }

  private view(
    go: Awaited<ReturnType<GroupCollectionService['loadGroup']>>,
    c: CollectionWithEntries | null,
  ) {
    const canOpen =
      go.paymentMode === 'host_pays' &&
      !!go.order &&
      go.order.status !== OrderStatus.cancelled &&
      go.status !== GroupOrderStatus.cancelled;
    const sheetsEnabled = this.sheets.enabled;
    if (!c) return { canOpen, sheetsEnabled, collection: null };
    const entries = c.entries.map((e) => ({
      id: e.id,
      participantId: e.participantId,
      name: e.name,
      amount: Number(e.amount),
      code: e.code,
      transferContent: transferContent(e.code, e.name),
      status: e.status,
      claimedAt: e.claimedAt?.toISOString() ?? null,
      paidAt: e.paidAt?.toISOString() ?? null,
    }));
    const paid = entries.filter((e) => e.status === 'paid');
    return {
      canOpen,
      sheetsEnabled,
      collection: {
        id: c.id,
        bankCode: c.bankCode,
        accountNumber: c.accountNumber,
        accountName: c.accountName,
        orderPaymentCode: go.order?.paymentCode ?? null,
        totalAmount: entries.reduce((s, e) => s + e.amount, 0),
        collectedAmount: paid.reduce((s, e) => s + e.amount, 0),
        paidCount: paid.length,
        entries,
        sheetUrl: c.sheetUrl,
        sheetWithQr: c.sheetWithQr,
        sheetDeletedAt: c.sheetDeletedAt?.toISOString() ?? null,
        updatedAt: c.updatedAt.toISOString(),
      },
    };
  }
}
