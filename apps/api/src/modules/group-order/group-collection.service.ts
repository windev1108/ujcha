import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { GroupCollectionEntryStatus, GroupOrderStatus, OrderStatus, Prisma } from '@prisma/client';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { buildXlsx } from '../../helper/xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { GroupOrderGateway } from './group-order.gateway';
import { GroupOrderService } from './group-order.service';
import { GoogleSheetsClient, type SheetCell } from './google-sheets.client';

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
/** Vị trí cột (0-based). Thành viên chỉ sửa được cột `tick`. */
const SHEET_COL = {
  index: 0,
  name: 1,
  items: 2,
  amount: 3,
  qr: 4,
  content: 5,
  tick: 6,
  status: 7,
  paidAt: 8,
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
const GRAY = { red: 0.44, green: 0.44, blue: 0.44 };
const INK = { red: 0.1, green: 0.1, blue: 0.1 };

interface RichText {
  text: string;
  runs: Array<{ startIndex: number; format: Record<string, unknown> }>;
}

/** "CÓ ĐÁ" → "Có đá"; giữ nguyên giá trị đã viết hoa đúng kiểu ("Size M"). */
function prettyOption(v: string): string {
  const t = v.trim();
  if (t.length > 1 && t === t.toLocaleUpperCase('vi') && t !== t.toLocaleLowerCase('vi')) {
    const lower = t.toLocaleLowerCase('vi');
    return lower.charAt(0).toLocaleUpperCase('vi') + lower.slice(1);
  }
  return t;
}

const STATUS_LABEL: Record<GroupCollectionEntryStatus, string> = {
  pending: 'Chưa chuyển',
  claimed: 'Đã chuyển',
  paid: 'Chủ nhóm đã nhận',
};

function entryStatusLabel(e: { status: GroupCollectionEntryStatus; confirmedBy: string | null }): string {
  return e.status === GroupCollectionEntryStatus.paid && e.confirmedBy === 'auto'
    ? 'Đã nhận (tự đối soát)'
    : STATUS_LABEL[e.status];
}

/** Chênh lệch chấp nhận khi đối soát chuyển khoản (làm tròn của app ngân hàng). */
const UNDERPAID_TOLERANCE = 1000;

/** Bỏ dấu/ký tự lạ — ngân hàng hay đổi gạch nối thành khoảng trắng hoặc bỏ hẳn. */
function normalizeForMatch(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Payload webhook SePay (chỉ các trường dùng tới). */
export interface SepayHostWebhookPayload {
  id: number | string;
  transferType: string;
  transferAmount: number;
  content?: string | null;
  accountNumber?: string | null;
  transactionDate?: string | null;
}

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
 * cá nhân của chủ. Mặc định xác nhận tay (thành viên báo đã chuyển → chủ nhóm xác nhận).
 * Tuỳ chọn nâng cao: chủ nhóm nối SePay của tài khoản đó → webhook tự đối soát theo mã.
 */
@Injectable()
export class GroupCollectionService {
  private readonly logger = new Logger(GroupCollectionService.name);
  private readonly pendingSync = new Map<string, NodeJS.Timeout>();
  private readonly checkedLegacyTab = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly groupOrders: GroupOrderService,
    private readonly gateway: GroupOrderGateway,
    private readonly sheets: GoogleSheetsClient,
    private readonly config: ConfigService,
  ) {}

  async getPayoutProfile(userId: string) {
    const p = await this.prisma.hostPayoutProfile.findUnique({ where: { userId } });
    if (!p) return null;
    return {
      bankCode: p.bankCode,
      accountNumber: p.accountNumber,
      autoConfirm:
        p.webhookToken && p.webhookSecret
          ? {
              enabled: true,
              webhookUrl: this.hostWebhookUrl(p.webhookToken),
              apiKey: p.webhookSecret,
              lastWebhookAt: p.lastWebhookAt?.toISOString() ?? null,
            }
          : { enabled: false, webhookUrl: null, apiKey: null, lastWebhookAt: null },
    };
  }

  /**
   * Bật tự đối soát (tuỳ chọn, nâng cao): tạo URL webhook + API key để chủ nhóm dán vào SePay
   * của tài khoản nhận tiền. Gọi lại = tạo key mới (key cũ hết hiệu lực), URL giữ nguyên.
   */
  async enableAutoConfirm(userId: string) {
    const p = await this.prisma.hostPayoutProfile.findUnique({ where: { userId } });
    if (!p) {
      fail('GROUP_COLLECTION_PROFILE_REQUIRED', 'Nhập tài khoản nhận tiền trước khi bật tự đối soát.');
    }
    await this.prisma.hostPayoutProfile.update({
      where: { userId },
      data: {
        webhookToken: p.webhookToken ?? randomBytes(12).toString('base64url'),
        webhookSecret: randomBytes(24).toString('base64url'),
      },
    });
    await this.broadcastHostCollections(userId);
    return this.getPayoutProfile(userId);
  }

  /** Tắt tự đối soát — quay về xác nhận tay. */
  async disableAutoConfirm(userId: string) {
    await this.prisma.hostPayoutProfile.updateMany({
      where: { userId },
      data: { webhookToken: null, webhookSecret: null, lastWebhookAt: null },
    });
    await this.broadcastHostCollections(userId);
    return this.getPayoutProfile(userId);
  }

  /**
   * Webhook SePay của tài khoản chủ nhóm: khớp mã trong nội dung chuyển khoản với khoản thu
   * đang mở của chủ nhóm đó → đánh dấu đã nhận. Chỉ lưu giao dịch khớp mã; giao dịch khác của
   * tài khoản cá nhân bị bỏ qua, không lưu.
   */
  async handleHostWebhook(
    webhookToken: string,
    authHeader: string | undefined,
    payload: SepayHostWebhookPayload,
  ): Promise<{ success: boolean; message: string }> {
    const profile = await this.prisma.hostPayoutProfile.findUnique({ where: { webhookToken } });
    if (!profile?.webhookSecret) return { success: false, message: 'Unknown webhook' };
    const given = Buffer.from((authHeader ?? '').replace(/^Apikey\s+/i, '').trim());
    const expected = Buffer.from(profile.webhookSecret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return { success: false, message: 'Unauthorized' };
    }
    await this.prisma.hostPayoutProfile.update({
      where: { id: profile.id },
      data: { lastWebhookAt: new Date() },
    });
    if (payload.transferType !== 'in') return { success: true, message: 'Skipped outgoing transfer' };

    const content = normalizeForMatch(payload.content ?? '');
    const collections = await this.prisma.groupCollection.findMany({
      where: {
        hostUserId: profile.userId,
        createdAt: { gte: new Date(Date.now() - SHEET_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) },
        entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } },
      },
      include: { entries: true, groupOrder: { select: { token: true } } },
    });
    const accountNumber = normalizeForMatch(payload.accountNumber ?? '');
    for (const c of collections) {
      // SePay gửi giao dịch của mọi tài khoản đã liên kết — chỉ nhận đúng tài khoản của phòng.
      if (accountNumber && normalizeForMatch(c.accountNumber) !== accountNumber) continue;
      const entry = c.entries.find(
        (e) => e.status !== GroupCollectionEntryStatus.paid && content.includes(normalizeForMatch(e.code)),
      );
      if (!entry) continue;

      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.groupCollectionTransaction.create({
            data: {
              collectionId: c.id,
              entryId: entry.id,
              hostUserId: profile.userId,
              providerTxId: String(payload.id),
              amount: new Prisma.Decimal(payload.transferAmount),
              content: (payload.content ?? '').slice(0, 500),
              transactionDate: payload.transactionDate ? new Date(payload.transactionDate) : null,
            },
          });
          const fresh = await tx.groupCollectionEntry.findUniqueOrThrow({ where: { id: entry.id } });
          const paidAmount = Number(fresh.paidAmount) + Number(payload.transferAmount);
          const enough = paidAmount >= Number(fresh.amount) - UNDERPAID_TOLERANCE;
          await tx.groupCollectionEntry.update({
            where: { id: entry.id },
            data: {
              paidAmount: new Prisma.Decimal(paidAmount),
              ...(enough
                ? { status: GroupCollectionEntryStatus.paid, paidAt: new Date(), confirmedBy: 'auto' }
                : {}),
            },
          });
        });
      } catch (err) {
        // SePay gửi lại cùng giao dịch → đã ghi nhận rồi.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return { success: true, message: 'Duplicate transaction' };
        }
        throw err;
      }
      await this.broadcast(c.groupOrder.token);
      return { success: true, message: 'Collection entry updated' };
    }
    return { success: true, message: 'No matching collection entry' };
  }

  private hostWebhookUrl(webhookToken: string): string {
    const base = (this.config.get<string>('APP_URL') ?? 'http://localhost:5000').replace(/\/+$/, '');
    return `${base}/webhooks/sepay/host/${webhookToken}`;
  }

  private async autoConfirmOn(hostUserId: string): Promise<boolean> {
    const p = await this.prisma.hostPayoutProfile.findUnique({
      where: { userId: hostUserId },
      select: { webhookToken: true, webhookSecret: true },
    });
    return !!(p?.webhookToken && p.webhookSecret);
  }

  /** Bật/tắt tự đối soát thì các phòng đang mở của chủ nhóm cập nhật nhãn ngay. */
  private async broadcastHostCollections(hostUserId: string) {
    const open = await this.prisma.groupCollection.findMany({
      where: { hostUserId, entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } } },
      select: { groupOrder: { select: { token: true } } },
    });
    for (const c of open) await this.broadcast(c.groupOrder.token);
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
    const autoConfirm = collection ? await this.autoConfirmOn(collection.hostUserId) : false;
    return this.view(go, collection, autoConfirm);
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
            confirmedBy: 'host',
          }
        : {
            status: GroupCollectionEntryStatus.pending,
            paidAt: null,
            claimedAt: null,
            paidAmount: new Prisma.Decimal(0),
            confirmedBy: null,
          },
    });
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
   * Dòng được nhận theo nội dung chuyển khoản (không theo vị trí). Google không áp vùng khoá lên
   * người sửa ẩn danh qua link, nên bảng có thể bị đổi (vd. link QR trỏ sang trang khác) — khi đó
   * trả `tampered` để ghi đè lại từ DB.
   */
  private async pullTicks(c: CollectionWithEntries): Promise<{ changed: boolean; tampered: boolean }> {
    if (!c.sheetId) return { changed: false, tampered: false };
    const rows = await this.sheets.getValues(
      c.sheetId,
      `${SHEET_TITLE}!A${SHEET_FIRST_DATA_ROW}:${colLetter(SHEET_COL.paidAt)}`,
      'FORMULA',
    );
    const byContent = new Map(c.entries.map((e) => [transferContent(e.code, e.name), e]));
    const ticked = new Map<string, boolean>();
    let tampered = false;
    for (const row of rows) {
      const content = row[SHEET_COL.content];
      const filled = row.some((v) => v !== '' && v !== null && v !== undefined && v !== false);
      if (typeof content !== 'string' || content === '') {
        // Dòng không phải của khoản thu nào mà có chữ → bị chèn thêm.
        if (filled) tampered = true;
        continue;
      }
      const e = byContent.get(content);
      if (!e || ticked.has(e.code)) {
        tampered = true;
        continue;
      }
      ticked.set(e.code, row[SHEET_COL.tick] === true);
      const qrOk =
        !c.sheetWithQr ||
        e.status === GroupCollectionEntryStatus.paid ||
        String(row[SHEET_COL.qr] ?? '').includes(`entry=${e.id}`);
      if (row[SHEET_COL.name] !== e.name || Number(row[SHEET_COL.amount]) !== Number(e.amount) || !qrOk) {
        tampered = true;
      }
    }
    if (ticked.size !== c.entries.length) tampered = true;

    let changed = false;
    for (const e of c.entries) {
      const tick = ticked.get(e.code);
      if (tick === undefined || e.status === GroupCollectionEntryStatus.paid) continue;
      if (tick && e.status === GroupCollectionEntryStatus.pending) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.pending },
          data: { status: GroupCollectionEntryStatus.claimed, claimedAt: new Date() },
        });
        changed = true;
      } else if (!tick && e.status === GroupCollectionEntryStatus.claimed) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.claimed },
          data: { status: GroupCollectionEntryStatus.pending, claimedAt: null },
        });
        changed = true;
      }
    }
    return { changed, tampered };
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
        const { changed, tampered } = await this.pullTicks(c);
        if (changed) await this.broadcast(c.groupOrder.token);
        else if (tampered) {
          this.logger.warn(`Bảng thu tiền bị sửa ngoài cột "Đã chuyển" — ghi đè lại (${c.groupOrder.token}).`);
          this.scheduleSheetSync(c.groupOrder.token);
        }
      } catch (err) {
        this.logger.warn(`Đọc Google Sheet thất bại (${c.groupOrder.token}): ${String(err)}`);
      }
    }
  }

  private async syncSheetNow(token: string) {
    const go = await this.loadGroup(token);
    let c = await this.loadCollection(go.id);
    if (!c?.sheetId) return;
    const fileId = c.sheetId;
    // Đọc tick mới nhất trước khi ghi đè, để không xoá mất ô thành viên vừa tick.
    if ((await this.pullTicks(c)).changed) {
      c = (await this.loadCollection(go.id))!;
      this.gateway.broadcastCollection(token, this.view(go, c, await this.autoConfirmOn(c.hostUserId)));
    }
    await this.dropLegacyQrTab(fileId);

    const items = await this.itemsByParticipant(c.entries.map((e) => e.participantId));
    const total = c.entries.reduce((s, e) => s + Number(e.amount), 0);
    const paid = c.entries.filter((e) => e.status === GroupCollectionEntryStatus.paid);
    const collected = paid.reduce((s, e) => s + Number(e.paidAmount), 0);
    const fmt = (d: Date | null) => (d ? VN_DATETIME.format(d) : '');

    const header: SheetCell[] = [];
    header[SHEET_COL.index] = 'STT';
    header[SHEET_COL.name] = 'Thành viên';
    header[SHEET_COL.items] = 'Món';
    header[SHEET_COL.amount] = 'Số tiền';
    header[SHEET_COL.qr] = c.sheetWithQr ? 'Mã QR' : '';
    header[SHEET_COL.content] = 'Nội dung chuyển khoản';
    header[SHEET_COL.tick] = '☑ Đã chuyển';
    header[SHEET_COL.status] = 'Trạng thái';
    header[SHEET_COL.paidAt] = 'Xác nhận lúc';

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
          ? 'Bấm "Mở mã QR của bạn" ở dòng của mình (mỗi người một trang QR riêng, không quét nhầm), chuyển xong tick "Đã chuyển".'
          : 'Chuyển khoản theo nội dung ở dòng của bạn, xong thì tick ô "Đã chuyển".',
      ],
      header,
      ...c.entries.map((e, i) => {
        const row: SheetCell[] = [];
        row[SHEET_COL.index] = i + 1;
        row[SHEET_COL.name] = e.name;
        row[SHEET_COL.items] = items.get(e.participantId)?.text ?? '';
        row[SHEET_COL.amount] = Number(e.amount);
        // Không nhúng ảnh QR vào bảng: nhiều mã cạnh nhau thì camera dễ quét nhầm mã người khác.
        // Mỗi dòng mở trang chỉ có đúng một mã QR của người đó.
        row[SHEET_COL.qr] =
          c.sheetWithQr && e.status !== GroupCollectionEntryStatus.paid
            ? `=HYPERLINK("${this.personalPayUrl(token, e.id)}"; "Mở mã QR của bạn")`
            : '';
        row[SHEET_COL.content] = transferContent(e.code, e.name);
        row[SHEET_COL.tick] = e.status !== GroupCollectionEntryStatus.pending;
        row[SHEET_COL.status] = entryStatusLabel(e);
        row[SHEET_COL.paidAt] = fmt(e.paidAt);
        return row;
      }),
    ];
    await this.sheets.replaceValues(fileId, SHEET_TITLE, rows);

    const sheetId = COLLECTION_SHEET_GRID_ID;
    const first = SHEET_FIRST_DATA_ROW - 1;
    const last = first + c.entries.length;
    const rowCount = Math.max(200, last + 20);
    const colWidths = [44, 150, 300, 100, 150, 190, 100, 160, 150];
    const bg: Record<GroupCollectionEntryStatus, { red: number; green: number; blue: number }> = {
      pending: { red: 1, green: 0.97, blue: 0.9 },
      claimed: { red: 0.9, green: 0.95, blue: 1 },
      paid: { red: 0.91, green: 0.97, blue: 0.92 },
    };
    const col = (index: number) => ({ startColumnIndex: index, endColumnIndex: index + 1 });

    await this.sheets.batchUpdate(fileId, [
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            gridProperties: { frozenRowCount: first, rowCount, columnCount: colWidths.length, hideGridlines: false },
          },
          fields: 'gridProperties(frozenRowCount,rowCount,columnCount,hideGridlines)',
        },
      },
      // Bố cục cũ (ô gộp, lưới QR, checkbox) có thể còn từ bản trước — dọn rồi dựng lại.
      { unmergeCells: { range: { sheetId, startRowIndex: first - 1, endRowIndex: rowCount } } },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: first, endRowIndex: rowCount },
          cell: {},
          fields: 'userEnteredFormat,dataValidation',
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
              textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
              backgroundColor: { red: 0.1, green: 0.235, blue: 0.204 },
              wrapStrategy: 'WRAP',
            },
          },
          fields: 'userEnteredFormat(textFormat,backgroundColor,wrapStrategy)',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 2, endRowIndex: 4, ...col(2) },
          cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' } } },
          fields: 'userEnteredFormat.numberFormat',
        },
      },
      ...colWidths.map((px, i) => ({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      })),
      ...(c.entries.length > 0
        ? [
            {
              repeatCell: {
                range: { sheetId, startRowIndex: first, endRowIndex: last, ...col(SHEET_COL.amount) },
                cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' } } },
                fields: 'userEnteredFormat.numberFormat',
              },
            },
            {
              repeatCell: {
                range: { sheetId, startRowIndex: first, endRowIndex: last, ...col(SHEET_COL.items) },
                cell: { userEnteredFormat: { wrapStrategy: 'WRAP' } },
                fields: 'userEnteredFormat.wrapStrategy',
              },
            },
            {
              setDataValidation: {
                range: { sheetId, startRowIndex: first, endRowIndex: last, ...col(SHEET_COL.tick) },
                rule: { condition: { type: 'BOOLEAN' }, strict: true },
              },
            },
            {
              repeatCell: {
                range: { sheetId, startRowIndex: first, endRowIndex: last, ...col(SHEET_COL.tick) },
                cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } },
                fields: 'userEnteredFormat.horizontalAlignment',
              },
            },
          ]
        : []),
      ...c.entries.map((e, i) => ({
        repeatCell: {
          range: { sheetId, startRowIndex: first + i, endRowIndex: first + i + 1, startColumnIndex: 0, endColumnIndex: colWidths.length },
          cell: { userEnteredFormat: { backgroundColor: bg[e.status], verticalAlignment: 'MIDDLE' } },
          fields: 'userEnteredFormat(backgroundColor,verticalAlignment)',
        },
      })),
      // Tên món chữ thường, tuỳ chọn nhỏ màu xám ở dòng dưới — đọc như hoá đơn.
      ...c.entries.map((e, i) => {
        const rich = items.get(e.participantId);
        return {
          updateCells: {
            start: { sheetId, rowIndex: first + i, columnIndex: SHEET_COL.items },
            rows: [
              {
                values: [
                  rich
                    ? { userEnteredValue: { stringValue: rich.text }, textFormatRuns: rich.runs }
                    : { userEnteredValue: { stringValue: '' } },
                ],
              },
            ],
            fields: 'userEnteredValue,textFormatRuns',
          },
        };
      }),
      {
        updateDimensionProperties: {
          range: { sheetId, dimension: 'ROWS', startIndex: first, endIndex: rowCount },
          properties: { pixelSize: 21 },
          fields: 'pixelSize',
        },
      },
      ...(c.entries.length > 0
        ? [{ autoResizeDimensions: { dimensions: { sheetId, dimension: 'ROWS', startIndex: first, endIndex: last } } }]
        : []),
    ]);
  }

  /** Trang trả tiền chỉ có đúng một mã QR của một người. */
  private personalPayUrl(token: string, entryId: string): string {
    const base = (this.config.get<string>('APP_PUBLIC_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');
    return `${base}/vi/group-order/${encodeURIComponent(token)}/collect?entry=${entryId}`;
  }

  /** Bảng tạo trước khi QR được vẽ ngay trong dòng có thêm tab "Mã QR" riêng — bỏ đi. */
  private async dropLegacyQrTab(fileId: string) {
    if (this.checkedLegacyTab.has(fileId)) return;
    const ids = await this.sheets.sheetIds(fileId);
    if (ids.includes(LEGACY_QR_GRID_ID)) {
      await this.sheets.batchUpdate(fileId, [{ deleteSheet: { sheetId: LEGACY_QR_GRID_ID } }]);
    }
    this.checkedLegacyTab.add(fileId);
  }

  /**
   * Mỗi món 2 dòng như hoá đơn: "2× Cacao Kem Muối" rồi dòng nhỏ màu xám "Size S · Có đá · + Trân châu".
   */
  private async itemsByParticipant(participantIds: string[]): Promise<Map<string, RichText>> {
    if (participantIds.length === 0) return new Map();
    const items = await this.prisma.groupOrderParticipantItem.findMany({
      where: { participantId: { in: participantIds } },
      select: {
        participantId: true,
        quantity: true,
        selectedOptions: true,
        toppingsJson: true,
        product: { select: { name: true } },
      },
    });
    const out = new Map<string, RichText>();
    for (const it of items) {
      const opts =
        it.selectedOptions && typeof it.selectedOptions === 'object' && !Array.isArray(it.selectedOptions)
          ? Object.values(it.selectedOptions as Record<string, unknown>).map((v) => prettyOption(String(v))).filter(Boolean)
          : [];
      const toppings = Array.isArray(it.toppingsJson)
        ? it.toppingsJson
            .map((t) => (t && typeof t === 'object' && !Array.isArray(t) ? String((t as { name?: unknown }).name ?? '') : ''))
            .filter(Boolean)
            .map((n) => `+ ${n}`)
        : [];
      const detail = [...opts, ...toppings].join(' · ');
      const rich = out.get(it.participantId) ?? { text: '', runs: [] };
      if (rich.text) rich.text += '\n';
      rich.runs.push({ startIndex: rich.text.length, format: { foregroundColor: INK, fontSize: 10, bold: false } });
      rich.text += `${it.quantity}× ${it.product.name.trim()}`;
      if (detail) {
        rich.text += '\n';
        rich.runs.push({ startIndex: rich.text.length, format: { foregroundColor: GRAY, fontSize: 9, bold: false } });
        rich.text += `    ${detail}`;
      }
      out.set(it.participantId, rich);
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
    autoConfirm: boolean,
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
      paidAmount: Number(e.paidAmount),
      confirmedBy: e.confirmedBy,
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
        /** Chủ nhóm đã nối SePay → tiền vào là tự xác nhận. */
        autoConfirm,
        entries,
        sheetUrl: c.sheetUrl,
        sheetWithQr: c.sheetWithQr,
        sheetDeletedAt: c.sheetDeletedAt?.toISOString() ?? null,
        updatedAt: c.updatedAt.toISOString(),
      },
    };
  }
}
