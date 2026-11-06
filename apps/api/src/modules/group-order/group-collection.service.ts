import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  GroupCollectionEntryStatus,
  GroupOrderStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isSepayBankCode, supportsSepayWebhook } from '../../helper/vietqr';
import { buildXlsx } from '../../helper/xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { GroupOrderGateway } from './group-order.gateway';
import { GroupOrderService } from './group-order.service';
import {
  GoogleSheetsClient,
  type SheetCell,
  type SheetRowGroup,
} from './google-sheets.client';

function generateEntryCode(): string {
  return `UJCHA-${randomBytes(4).toString('hex').toUpperCase()}`;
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

/** Tên chủ tài khoản như ngân hàng hiển thị: in hoa, không dấu. */
export function normalizeAccountName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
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

/**
 * Kiểu QR trên bảng: `per_member` — mỗi người một QR điền sẵn số tiền + nội dung;
 * `single` — một QR tài khoản chung, người chuyển tự nhập số tiền.
 */
export const SHEET_QR_MODES = ['per_member', 'single'] as const;
export type SheetQrMode = (typeof SHEET_QR_MODES)[number];

/**
 * Trang QR trên web. Sheets chặn IMAGE() với file tạo qua API nên bảng chỉ gắn link:
 * điện thoại bấm vào mở trang để lưu ảnh QR, PC rê chuột thấy link rồi bấm mở.
 */
export function collectQrPageUrl(token: string, code?: string): string {
  const base = (process.env.APP_PUBLIC_URL ?? 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );
  const url = `${base}/group-order/${encodeURIComponent(token)}/collect/qr`;
  return code ? `${url}?code=${encodeURIComponent(code)}` : url;
}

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

const VN_DATE = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const VN_MONEY = new Intl.NumberFormat('vi-VN');
const VN_DATETIME = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "Thu tiền nhóm 29-10-2026 - UJCHA-FE700225" — ngày tạo đơn nhóm + mã đơn. */
export function collectionSheetTitle(
  groupCreatedAt: Date,
  paymentCode: string | null,
): string {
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
    groupOrder: {
      status: GroupOrderStatus;
      order: { status: OrderStatus } | null;
    };
  },
  now: Date,
  day = 24 * 60 * 60 * 1000,
): string | null {
  if (
    c.groupOrder.status === GroupOrderStatus.cancelled ||
    c.groupOrder.order?.status === OrderStatus.cancelled
  ) {
    return 'đơn đã huỷ';
  }
  if (now.getTime() - c.createdAt.getTime() >= SHEET_MAX_AGE_DAYS * day) {
    return `quá ${SHEET_MAX_AGE_DAYS} ngày`;
  }
  const done =
    c.entries.length > 0 &&
    c.entries.every((e) => e.status === GroupCollectionEntryStatus.paid);
  if (done) {
    const lastPaid = Math.max(
      ...c.entries.map((e) => e.paidAt?.getTime() ?? 0),
    );
    if (now.getTime() - lastPaid >= SHEET_KEEP_AFTER_DONE_DAYS * day) {
      return `đã thu xong ${SHEET_KEEP_AFTER_DONE_DAYS} ngày`;
    }
  }
  return null;
}

/** Thiếu chừng này vẫn coi là đủ (app ngân hàng làm tròn, phí lẻ). */
const UNDERPAID_TOLERANCE = 1000;

/** Ngân hàng hay đổi khoảng trắng/gạch nối hoặc viết thường nội dung — chỉ so chữ và số. */
function normalizeForMatch(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Payload webhook SePay (chỉ các trường dùng tới). */
export interface SepayHostWebhookPayload {
  id: number | string;
  transferType: string;
  transferAmount: number;
  content?: string | null;
  code?: string | null;
  accountNumber?: string | null;
  transactionDate?: string | null;
}

/** URL chủ nhóm dán vào SePay → Webhooks. */
export function hostWebhookUrl(webhookToken: string): string {
  const base = (process.env.APP_URL ?? 'http://localhost:5000').replace(
    /\/+$/,
    '',
  );
  return `${base}/webhooks/sepay/host/${webhookToken}`;
}

/** SePay gửi giờ Việt Nam không kèm múi giờ ("2026-11-02 14:02:37"). */
function parseSepayDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(
    /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(' ', 'T')}+07:00`,
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

function fail(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

type CollectionWithEntries = Prisma.GroupCollectionGetPayload<{
  include: { entries: { orderBy: { createdAt: 'asc' } } };
}>;

/**
 * Phòng thu tiền cho đơn "chủ trả": thành viên chuyển khoản trả lại chủ nhóm vào tài khoản
 * cá nhân của chủ. Mặc định xác nhận tay: thành viên báo đã chuyển → chủ nhóm xác nhận.
 * Tuỳ chọn: chủ nhóm nối SePay của tài khoản đó (1 lần cho mọi đơn) → webhook tự xác nhận theo mã.
 */
@Injectable()
export class GroupCollectionService {
  private readonly logger = new Logger(GroupCollectionService.name);
  private readonly pendingSync = new Map<string, NodeJS.Timeout>();
  private readonly checkedLegacyTab = new Set<string>();
  /** Quyền "ai có link" đã đặt cho từng file — tránh gọi Drive mỗi lần đồng bộ. */
  private readonly linkRole = new Map<string, 'reader' | 'writer'>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly groupOrders: GroupOrderService,
    private readonly gateway: GroupOrderGateway,
    private readonly sheets: GoogleSheetsClient,
  ) {}

  async getPayoutProfile(userId: string) {
    const p = await this.prisma.hostPayoutProfile.findUnique({
      where: { userId },
    });
    if (!p) return null;
    const on = !!(p.webhookToken && p.webhookSecret);
    return {
      bankCode: p.bankCode,
      accountNumber: p.accountNumber,
      accountName: p.accountName ?? '',
      autoConfirm: {
        enabled: on,
        webhookUrl: on ? hostWebhookUrl(p.webhookToken!) : null,
        apiKey: on ? p.webhookSecret : null,
        lastWebhookAt: on ? (p.lastWebhookAt?.toISOString() ?? null) : null,
      },
    };
  }

  /**
   * Bật tự xác nhận: tạo URL webhook + API key để chủ nhóm dán vào SePay một lần — áp dụng cho
   * mọi đơn nhóm sau này của người đó. Gọi lại = tạo key mới (key cũ hết hiệu lực), URL giữ nguyên.
   */
  async enableAutoConfirm(userId: string) {
    const p = await this.prisma.hostPayoutProfile.findUnique({
      where: { userId },
    });
    if (!p) {
      fail(
        'GROUP_COLLECTION_PROFILE_REQUIRED',
        'Mở phòng thu tiền với tài khoản nhận tiền trước khi bật tự xác nhận.',
      );
    }
    if (!supportsSepayWebhook(p.bankCode)) {
      fail(
        'GROUP_COLLECTION_BANK_NO_WEBHOOK',
        'SePay chưa hỗ trợ tự xác nhận cho ngân hàng này. Đổi sang ngân hàng khác để bật.',
      );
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

  /** Tắt tự xác nhận — các phòng quay về xác nhận tay. */
  async disableAutoConfirm(userId: string) {
    await this.prisma.hostPayoutProfile.updateMany({
      where: { userId },
      data: { webhookToken: null, webhookSecret: null, lastWebhookAt: null },
    });
    await this.broadcastHostCollections(userId);
    return this.getPayoutProfile(userId);
  }

  /**
   * Webhook SePay của tài khoản chủ nhóm: khớp mã trong nội dung chuyển khoản với khoản thu đang mở
   * của chủ nhóm đó → "Đã nhận", phòng và Google Sheet cập nhật ngay. Chỉ lưu giao dịch khớp mã;
   * giao dịch khác của tài khoản cá nhân bị bỏ qua, không lưu.
   */
  async handleHostWebhook(
    webhookToken: string,
    authHeader: string | undefined,
    payload: SepayHostWebhookPayload,
  ): Promise<{ success: boolean; message: string }> {
    const profile = await this.prisma.hostPayoutProfile.findUnique({
      where: { webhookToken },
    });
    if (!profile?.webhookSecret) {
      throw new UnauthorizedException({
        code: 'HOST_WEBHOOK_UNKNOWN',
        message: 'Unknown webhook',
      });
    }
    const given = Buffer.from(
      (authHeader ?? '').replace(/^Apikey\s+/i, '').trim(),
    );
    const expected = Buffer.from(profile.webhookSecret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException({
        code: 'HOST_WEBHOOK_UNAUTHORIZED',
        message: 'Unauthorized',
      });
    }
    await this.prisma.hostPayoutProfile.update({
      where: { id: profile.id },
      data: { lastWebhookAt: new Date() },
    });
    if (payload.transferType !== 'in')
      return { success: true, message: 'Skipped outgoing transfer' };

    const content = normalizeForMatch(
      `${payload.content ?? ''} ${payload.code ?? ''}`,
    );
    const accountNumber = normalizeForMatch(payload.accountNumber ?? '');
    const collections = await this.prisma.groupCollection.findMany({
      where: {
        hostUserId: profile.userId,
        createdAt: {
          gte: new Date(Date.now() - SHEET_MAX_AGE_DAYS * 24 * 60 * 60 * 1000),
        },
        entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } },
      },
      include: { entries: true, groupOrder: { select: { token: true } } },
    });
    for (const c of collections) {
      if (!supportsSepayWebhook(c.bankCode)) continue;
      // SePay gửi giao dịch của mọi tài khoản đã liên kết — chỉ nhận đúng tài khoản của phòng.
      if (accountNumber && normalizeForMatch(c.accountNumber) !== accountNumber)
        continue;
      const entry = c.entries.find(
        (e) =>
          e.status !== GroupCollectionEntryStatus.paid &&
          content.includes(normalizeForMatch(e.code)),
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
              transactionDate: parseSepayDate(payload.transactionDate),
            },
          });
          const fresh = await tx.groupCollectionEntry.findUniqueOrThrow({
            where: { id: entry.id },
          });
          const paidAmount =
            Number(fresh.paidAmount) + Number(payload.transferAmount);
          const enough =
            paidAmount >= Number(fresh.amount) - UNDERPAID_TOLERANCE;
          await tx.groupCollectionEntry.update({
            where: { id: entry.id },
            data: {
              paidAmount: new Prisma.Decimal(paidAmount),
              ...(enough
                ? {
                    status: GroupCollectionEntryStatus.paid,
                    paidAt: new Date(),
                    claimedAt: fresh.claimedAt ?? new Date(),
                    confirmedBy: 'auto',
                  }
                : {}),
            },
          });
        });
      } catch (err) {
        // SePay gửi lại cùng giao dịch → đã ghi nhận rồi.
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          return { success: true, message: 'Duplicate transaction' };
        }
        throw err;
      }
      await this.broadcast(c.groupOrder.token);
      return { success: true, message: 'Collection entry updated' };
    }
    return { success: true, message: 'No matching collection entry' };
  }

  /** Phòng tự xác nhận khi chủ nhóm đã bật webhook SePay và ngân hàng của phòng được SePay hỗ trợ. */
  private async autoConfirmOn(c: {
    hostUserId: string;
    bankCode: string;
  }): Promise<boolean> {
    if (!supportsSepayWebhook(c.bankCode)) return false;
    const p = await this.prisma.hostPayoutProfile.findUnique({
      where: { userId: c.hostUserId },
      select: { webhookToken: true, webhookSecret: true },
    });
    return !!(p?.webhookToken && p.webhookSecret);
  }

  /**
   * Tự xác nhận → bảng chỉ xem (không ai sửa được, trạng thái do webhook cập nhật);
   * xác nhận tay → ai có link sửa được, nhưng vùng khoá chỉ chừa cột "Tôi đã chuyển".
   */
  private async applyLinkRole(fileId: string, role: 'reader' | 'writer') {
    if (this.linkRole.get(fileId) === role) return;
    await this.sheets.setLinkRole(fileId, role);
    this.linkRole.set(fileId, role);
  }

  /** Bật/tắt tự xác nhận thì các phòng đang mở của chủ nhóm cập nhật ngay (nhãn + hướng dẫn trên bảng). */
  private async broadcastHostCollections(hostUserId: string) {
    const open = await this.prisma.groupCollection.findMany({
      where: {
        hostUserId,
        entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } },
      },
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
    return this.view(
      go,
      collection,
      collection ? await this.autoConfirmOn(collection) : false,
    );
  }

  async open(
    token: string,
    sessionToken: string,
    input: { bankCode: string; accountNumber: string; accountName: string },
  ) {
    const { go, participant } = await this.groupOrders.resolveParticipant(
      token,
      sessionToken,
    );
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới mở được phòng thu tiền.',
      });
    }
    if (go.paymentMode !== 'host_pays') {
      fail(
        'GROUP_COLLECTION_HOST_PAYS_ONLY',
        'Phòng thu tiền chỉ dùng cho đơn chủ nhóm trả.',
      );
    }
    const order = go.orderId
      ? await this.prisma.order.findUnique({
          where: { id: go.orderId },
          select: { status: true },
        })
      : null;
    if (
      !order ||
      order.status === OrderStatus.cancelled ||
      go.status === GroupOrderStatus.cancelled
    ) {
      fail(
        'GROUP_COLLECTION_ORDER_REQUIRED',
        'Đặt đơn thành công rồi mới thu tiền được.',
      );
    }
    const bankCode = input.bankCode.trim();
    const accountNumber = input.accountNumber.replace(/\s+/g, '');
    if (!bankCode)
      fail('GROUP_COLLECTION_BANK_REQUIRED', 'Vui lòng chọn ngân hàng.');
    if (!isSepayBankCode(bankCode))
      fail(
        'GROUP_COLLECTION_BANK_UNSUPPORTED',
        'Ngân hàng này chưa được hỗ trợ.',
      );
    if (!/^[0-9A-Za-z]{4,30}$/.test(accountNumber)) {
      fail('GROUP_COLLECTION_ACCOUNT_INVALID', 'Số tài khoản không hợp lệ.');
    }

    const accountName = normalizeAccountName(input.accountName ?? '');
    if (accountName.length < 2)
      fail(
        'GROUP_COLLECTION_ACCOUNT_NAME_REQUIRED',
        'Vui lòng nhập tên chủ tài khoản.',
      );

    await this.prisma.$transaction([
      this.prisma.hostPayoutProfile.upsert({
        where: { userId: go.hostUserId },
        create: { userId: go.hostUserId, bankCode, accountNumber, accountName },
        update: { bankCode, accountNumber, accountName },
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
        this.logger.warn(
          `Tạo Google Sheet thất bại (${token}): ${String(err)}`,
        );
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

    const byParticipant = new Map(
      collection.entries.map((e) => [e.participantId, e]),
    );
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
      data: {
        status: GroupCollectionEntryStatus.claimed,
        claimedAt: new Date(),
      },
    });
    if (res.count === 0) {
      // Đã báo/đã nhận rồi thì coi như thành công; chỉ báo lỗi khi khoản thu không tồn tại.
      const go = await this.loadGroup(token);
      await this.loadEntry(go.id, entryId);
    }
    return this.broadcast(token);
  }

  async confirm(
    token: string,
    sessionToken: string,
    entryId: string,
    paid: boolean,
  ) {
    const { go, participant } = await this.groupOrders.resolveParticipant(
      token,
      sessionToken,
    );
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

  /**
   * Chủ nhóm xoá phòng thu tiền: bảng Google Sheet vào thùng rác Drive (link công khai có số tài
   * khoản, không để lại), rồi xoá phòng cùng các khoản thu. Muốn thu lại thì mở phòng mới.
   */
  async remove(token: string, sessionToken: string) {
    const { go, participant } = await this.groupOrders.resolveParticipant(
      token,
      sessionToken,
    );
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới xoá được phòng thu tiền.',
      });
    }
    const collection = await this.prisma.groupCollection.findUnique({
      where: { groupOrderId: go.id },
      select: { id: true, sheetId: true },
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
    this.checkedLegacyTab.delete(collection.sheetId ?? '');
    return this.broadcast(token);
  }

  /** Chủ nhóm tạo lại bảng (nếu lần tự tạo lỗi), bật/tắt mã QR hoặc đổi kiểu QR. */
  async publishSheet(
    token: string,
    sessionToken: string,
    withQr: boolean,
    qrMode?: SheetQrMode,
  ) {
    const { participant } = await this.groupOrders.resolveParticipant(
      token,
      sessionToken,
    );
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới tạo được bảng theo dõi.',
      });
    }
    if (!this.sheets.enabled) {
      fail('GROUP_COLLECTION_SHEETS_DISABLED', 'Quán chưa bật Google Sheets.');
    }
    await this.ensureSheet(token, withQr, qrMode);
    return this.broadcast(token);
  }

  /**
   * Google Sheet gửi cả nhóm: ai có link đều sửa được, nhưng cả trang bị khoá trừ cột
   * "Đã chuyển" — thành viên chuyển khoản xong tự tick, không đụng được số tiền.
   */
  private async ensureSheet(
    token: string,
    withQr: boolean,
    qrMode?: SheetQrMode,
  ) {
    const go = await this.loadGroup(token);
    const collection = await this.prisma.groupCollection.findUnique({
      where: { groupOrderId: go.id },
    });
    if (!collection) {
      throw new NotFoundException({
        code: 'GROUP_COLLECTION_NOT_FOUND',
        message: 'Chưa mở phòng thu tiền.',
      });
    }
    const mode = qrMode ?? (collection.sheetQrMode as SheetQrMode);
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
        data: {
          sheetId: sheet.id,
          sheetUrl: sheet.url,
          sheetWithQr: withQr,
          sheetQrMode: mode,
          sheetDeletedAt: null,
        },
      });
    } else if (
      collection.sheetWithQr !== withQr ||
      collection.sheetQrMode !== mode
    ) {
      await this.prisma.groupCollection.update({
        where: { id: collection.id },
        data: { sheetWithQr: withQr, sheetQrMode: mode },
      });
    }
    await this.syncSheetNow(token);
  }

  async exportXlsx(
    token: string,
    sessionToken: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { go, participant } = await this.groupOrders.resolveParticipant(
      token,
      sessionToken,
    );
    if (!participant.isHost) {
      throw new ForbiddenException({
        code: 'GROUP_COLLECTION_HOST_ONLY',
        message: 'Chỉ chủ nhóm mới tải được bảng thu tiền.',
      });
    }
    const collection = await this.loadCollection(go.id);
    if (!collection) {
      throw new NotFoundException({
        code: 'GROUP_COLLECTION_NOT_FOUND',
        message: 'Chưa mở phòng thu tiền.',
      });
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
          this.logger.warn(
            `Đồng bộ Google Sheet thất bại (${token}): ${String(err)}`,
          ),
        );
      }, SYNC_DEBOUNCE_MS),
    );
  }

  /**
   * Đọc bảng: lấy ô "Đã chuyển" thành viên tick và phát hiện ô khác bị sửa.
   * Dòng được nhận theo nội dung chuyển khoản (không theo vị trí), để dòng bị chèn/xoá không làm
   * nhận nhầm người. Google không áp vùng khoá lên người sửa ẩn danh qua link,
   * nên bảng có thể bị đổi — khi đó trả `tampered` để ghi đè lại từ DB.
   * `groups`: nhóm dòng của bố cục cũ (khối QR vẽ bằng ô) — cần bỏ khi ghi lại.
   */
  private async pullTicks(c: CollectionWithEntries): Promise<{
    changed: boolean;
    tampered: boolean;
    groups: SheetRowGroup[];
  }> {
    if (!c.sheetId) return { changed: false, tampered: false, groups: [] };
    const [rows, groups] = await Promise.all([
      this.sheets.getValues(
        c.sheetId,
        `${SHEET_TITLE}!A${SHEET_FIRST_DATA_ROW}:${colLetter(SHEET_COL.paidAt)}`,
        'FORMULA',
      ),
      this.sheets.rowGroups(c.sheetId, COLLECTION_SHEET_GRID_ID),
    ]);
    const byContent = new Map(
      c.entries.map((e) => [transferContent(e.code, e.name), e]),
    );
    // null: ô không phải ô tick (vd. bảng vừa chuyển từ chế độ tự xác nhận) — không suy ra gì, chỉ ghi lại bảng.
    const ticked = new Map<string, boolean | null>();
    let tampered = false;
    for (const row of rows) {
      const content = row[SHEET_COL.content];
      const filled = row.some(
        (v) => v !== '' && v !== null && v !== undefined && v !== false,
      );
      if (typeof content !== 'string' || content === '') {
        if (filled) tampered = true;
        continue;
      }
      const e = byContent.get(content);
      if (!e || ticked.has(e.code)) {
        tampered = true;
        continue;
      }
      const cell = row[SHEET_COL.tick];
      ticked.set(e.code, typeof cell === 'boolean' ? cell : null);
      if (typeof cell !== 'boolean') tampered = true;
      if (
        row[SHEET_COL.name] !== e.name ||
        Number(row[SHEET_COL.amount]) !== Number(e.amount) ||
        row[SHEET_COL.status] !== (e.status === GroupCollectionEntryStatus.paid)
      ) {
        tampered = true;
      }
    }
    if (ticked.size !== c.entries.length || groups.length > 0) tampered = true;

    let changed = false;
    for (const e of c.entries) {
      const tick = ticked.get(e.code);
      if (
        tick === undefined ||
        tick === null ||
        e.status === GroupCollectionEntryStatus.paid
      )
        continue;
      // Chỉ nhận thay đổi do thành viên tick trên bảng: ô vẫn bằng giá trị hệ thống ghi lần trước thì
      // trạng thái trong app (vd. vừa bấm "Tôi đã chuyển khoản") là mới hơn, không được kéo ngược lại.
      // Bảng cũ chưa có sheetTick: chỉ nhận chiều tick (an toàn), không tự bỏ báo đã chuyển.
      const editedOnSheet = e.sheetTick === null ? tick : tick !== e.sheetTick;
      if (!editedOnSheet) continue;
      if (tick && e.status === GroupCollectionEntryStatus.pending) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.pending },
          data: {
            status: GroupCollectionEntryStatus.claimed,
            claimedAt: new Date(),
            sheetTick: true,
          },
        });
        changed = true;
      } else if (!tick && e.status === GroupCollectionEntryStatus.claimed) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: e.id, status: GroupCollectionEntryStatus.claimed },
          data: {
            status: GroupCollectionEntryStatus.pending,
            claimedAt: null,
            sheetTick: false,
          },
        });
        changed = true;
      }
    }
    return { changed, tampered, groups };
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
        groupOrder: {
          select: {
            token: true,
            status: true,
            order: { select: { status: true } },
          },
        },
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
        this.logger.log(
          `Đã dọn Google Sheet thu tiền (${c.groupOrder.token}): ${reason}`,
        );
        this.gateway.broadcastCollection(
          c.groupOrder.token,
          await this.get(c.groupOrder.token),
        );
      } catch (err) {
        this.logger.warn(
          `Dọn Google Sheet thất bại (${c.groupOrder.token}): ${String(err)}`,
        );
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
      include: {
        entries: { orderBy: { createdAt: 'asc' } },
        groupOrder: { select: { token: true } },
      },
    });
    for (const c of active) {
      try {
        // Bảng tự xác nhận là chỉ xem — không có gì để đọc.
        if (await this.autoConfirmOn(c)) continue;
        const { changed, tampered } = await this.pullTicks(c);
        if (changed) await this.broadcast(c.groupOrder.token);
        else if (tampered) {
          this.logger.warn(
            `Bảng thu tiền bị sửa ngoài cột "Tôi đã chuyển" — ghi đè lại (${c.groupOrder.token}).`,
          );
          this.scheduleSheetSync(c.groupOrder.token);
        }
      } catch (err) {
        this.logger.warn(
          `Đọc Google Sheet thất bại (${c.groupOrder.token}): ${String(err)}`,
        );
      }
    }
  }

  /**
   * Mỗi người 1 dòng. Bật QR thì gắn link trang QR trên web (Sheets không hiện được ảnh):
   * - `per_member`: ô "Mã QR" ở dòng người còn chưa chuyển trỏ tới QR riêng đã điền số tiền.
   * - `single`: ô tài khoản ở đầu bảng trỏ tới một QR chung, ai cũng tự nhập số tiền.
   */
  private async syncSheetNow(token: string) {
    const go = await this.loadGroup(token);
    let c = await this.loadCollection(go.id);
    if (!c?.sheetId) return;
    const fileId = c.sheetId;
    // Tự xác nhận: bảng chỉ để xem, trạng thái do webhook ngân hàng cập nhật — không đọc tick.
    // Xác nhận tay: đọc tick mới nhất trước khi ghi đè, để không xoá mất ô thành viên vừa tick.
    const auto = await this.autoConfirmOn(c);
    const pulled = auto
      ? {
          changed: false,
          groups: await this.sheets.rowGroups(fileId, COLLECTION_SHEET_GRID_ID),
        }
      : await this.pullTicks(c);
    if (pulled.changed) {
      c = (await this.loadCollection(go.id))!;
      this.gateway.broadcastCollection(token, this.view(go, c, auto));
    }
    await this.dropLegacyQrTab(fileId);
    await this.applyLinkRole(fileId, auto ? 'reader' : 'writer');

    const items = await this.itemsByParticipant(
      c.entries.map((e) => e.participantId),
    );
    const total = c.entries.reduce((s, e) => s + Number(e.amount), 0);
    const paid = c.entries.filter(
      (e) => e.status === GroupCollectionEntryStatus.paid,
    );
    const collected = paid.reduce((s, e) => s + Number(e.paidAmount), 0);
    const fmt = (d: Date | null) => (d ? VN_DATETIME.format(d) : '');
    const perMember = c.sheetWithQr && c.sheetQrMode !== 'single';
    const single = c.sheetWithQr && c.sheetQrMode === 'single';
    const rowCount = Math.max(
      200,
      SHEET_FIRST_DATA_ROW + c.entries.length + 20,
    );

    const header: SheetCell[] = [];
    header[SHEET_COL.index] = 'STT';
    header[SHEET_COL.name] = 'Thành viên';
    header[SHEET_COL.items] = 'Món';
    header[SHEET_COL.amount] = 'Số tiền';
    header[SHEET_COL.qr] = 'Mã QR';
    header[SHEET_COL.content] = 'Nội dung chuyển khoản';
    header[SHEET_COL.tick] = auto ? 'Trạng thái' : 'Tôi đã chuyển';
    header[SHEET_COL.status] = auto ? 'Đã nhận' : 'Chủ nhóm đã nhận';
    header[SHEET_COL.paidAt] = auto
      ? 'Hệ thống tự động xác nhận lúc'
      : 'Chủ nhóm nhận lúc';

    const account = `${c.bankCode} · ${c.accountNumber} · ${c.accountName}`;
    const howToPay = perMember
      ? 'Bấm "📱 Mở mã QR" ở dòng của bạn (điện thoại: lưu ảnh QR rồi quét trong app ngân hàng; máy tính: bấm link để mở mã).'
      : single
        ? 'Bấm dòng "Chuyển khoản vào" để mở mã QR, quét rồi tự nhập đúng số tiền và nội dung chuyển khoản ở dòng của bạn.'
        : 'Chuyển khoản đúng số tiền và nội dung ở dòng của bạn.';
    const howToConfirm = auto
      ? 'Giữ nguyên nội dung chuyển khoản: tiền vào tài khoản là hệ thống tự xác nhận sau vài giây. Bảng chỉ để xem, không cần tick hay báo lại.'
      : 'Chuyển xong tick ô "Tôi đã chuyển" ở dòng của bạn; chủ nhóm kiểm tra tài khoản rồi xác nhận "Chủ nhóm đã nhận".';
    const autoStatus = (e: (typeof c.entries)[number]) => {
      if (e.status === GroupCollectionEntryStatus.paid) return '✅ Đã nhận';
      const got = Number(e.paidAmount);
      if (got > 0)
        return `⚠️ Còn thiếu ${VN_MONEY.format(Number(e.amount) - got)}đ`;
      return e.status === GroupCollectionEntryStatus.claimed
        ? '⏳ Đã báo chuyển, chờ ngân hàng'
        : '⏳ Chờ chuyển khoản';
    };
    const rows: SheetCell[][] = [
      [
        `Thu tiền đơn nhóm ${go.order?.paymentCode ?? ''}`.trim(),
        null,
        auto
          ? '⚡ Tự động xác nhận khi tiền vào tài khoản — bảng chỉ để xem'
          : null,
      ],
      // Nhãn ở cột B: cột A là STT nên rất hẹp.
      [
        null,
        'Chuyển khoản vào',
        single ? `${account}   📱 Bấm để mở mã QR` : account,
      ],
      [
        null,
        'Đã nhận',
        collected,
        `${paid.length}/${c.entries.length} người · cập nhật ${fmt(new Date())}`,
      ],
      [null, 'Còn lại', total - collected],
      [null, 'Cách trả', `${howToPay} ${howToConfirm}`],
      header,
    ];
    c.entries.forEach((e, i) => {
      const row: SheetCell[] = [];
      row[SHEET_COL.index] = i + 1;
      row[SHEET_COL.name] = e.name;
      row[SHEET_COL.items] = items.get(e.participantId) ?? '';
      row[SHEET_COL.amount] = Number(e.amount);
      row[SHEET_COL.qr] =
        perMember && e.status !== GroupCollectionEntryStatus.paid
          ? '📱 Mở mã QR'
          : '';
      row[SHEET_COL.content] = transferContent(e.code, e.name);
      if (auto) {
        row[SHEET_COL.tick] = autoStatus(e);
        row[SHEET_COL.status] = Number(e.paidAmount);
        row[SHEET_COL.paidAt] =
          e.paidAt && e.confirmedBy === 'host'
            ? `${fmt(e.paidAt)} · chủ nhóm xác nhận`
            : fmt(e.paidAt);
      } else {
        row[SHEET_COL.tick] = e.status !== GroupCollectionEntryStatus.pending;
        row[SHEET_COL.status] = e.status === GroupCollectionEntryStatus.paid;
        row[SHEET_COL.paidAt] =
          e.paidAt && e.confirmedBy === 'auto'
            ? `${fmt(e.paidAt)} · tự động`
            : fmt(e.paidAt);
      }
      rows.push(row);
    });
    await this.sheets.replaceValues(fileId, SHEET_TITLE, rows);

    const sheetId = COLLECTION_SHEET_GRID_ID;
    const first = SHEET_FIRST_DATA_ROW - 1;
    const lastCol = SHEET_COL.paidAt + 1;
    const white = { red: 1, green: 1, blue: 1 };
    const forest = { red: 0.1, green: 0.235, blue: 0.204 };
    const bg: Record<
      GroupCollectionEntryStatus,
      { red: number; green: number; blue: number }
    > = {
      pending: { red: 1, green: 0.97, blue: 0.9 },
      claimed: { red: 0.9, green: 0.95, blue: 1 },
      paid: { red: 0.91, green: 0.97, blue: 0.92 },
    };
    const col = (index: number) => ({
      startColumnIndex: index,
      endColumnIndex: index + 1,
    });
    const widths: Array<[number, number]> = [
      [SHEET_COL.index, 44],
      [SHEET_COL.name, 150],
      [SHEET_COL.items, 280],
      [SHEET_COL.amount, 100],
      [SHEET_COL.qr, 120],
      [SHEET_COL.content, 190],
      [SHEET_COL.tick, auto ? 210 : 110],
      [SHEET_COL.status, auto ? 110 : 140],
      [SHEET_COL.paidAt, auto ? 230 : 160],
    ];
    const line = {
      style: 'SOLID',
      color: { red: 0.85, green: 0.85, blue: 0.85 },
    };
    const rowsRange = (startRowIndex: number, endRowIndex: number) => ({
      sheetId,
      startRowIndex,
      endRowIndex,
      startColumnIndex: 0,
      endColumnIndex: lastCol,
    });
    const linkFormat = (uri: string) => ({
      userEnteredFormat: {
        textFormat: {
          bold: true,
          underline: true,
          foregroundColor: forest,
          link: { uri },
        },
      },
    });

    const requests: unknown[] = [
      // Bảng từ bố cục cũ còn nhóm dòng của khối QR vẽ bằng ô.
      ...pulled.groups.map((g) => ({
        deleteDimensionGroup: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: g.range.startIndex,
            endIndex: g.range.endIndex,
          },
        },
      })),
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            gridProperties: {
              frozenRowCount: first,
              rowCount,
              columnCount: lastCol,
              hideGridlines: false,
            },
          },
          fields:
            'gridProperties(frozenRowCount,rowCount,columnCount,hideGridlines)',
        },
      },
      {
        unmergeCells: {
          range: { sheetId, startRowIndex: first - 1, endRowIndex: rowCount },
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: first, endRowIndex: rowCount },
          cell: {},
          fields: 'userEnteredFormat,dataValidation',
        },
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: first,
            endIndex: rowCount,
          },
          properties: { pixelSize: 28, hiddenByUser: false },
          fields: 'pixelSize,hiddenByUser',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
          cell: {
            userEnteredFormat: { textFormat: { bold: true, fontSize: 13 } },
          },
          fields: 'userEnteredFormat.textFormat',
        },
      },
      {
        // Ô tài khoản là link QR chung khi chọn kiểu `single`; kiểu khác thì bỏ link cũ.
        repeatCell: {
          range: { sheetId, startRowIndex: 1, endRowIndex: 2, ...col(2) },
          cell: single
            ? linkFormat(collectQrPageUrl(go.token))
            : { userEnteredFormat: { textFormat: {} } },
          fields: 'userEnteredFormat.textFormat',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: first - 1, endRowIndex: first },
          cell: {
            userEnteredFormat: {
              textFormat: { bold: true, foregroundColor: white },
              backgroundColor: forest,
              wrapStrategy: 'WRAP',
              verticalAlignment: 'MIDDLE',
            },
          },
          fields:
            'userEnteredFormat(textFormat,backgroundColor,wrapStrategy,verticalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 2, endRowIndex: 4, ...col(2) },
          cell: {
            userEnteredFormat: {
              numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' },
            },
          },
          fields: 'userEnteredFormat.numberFormat',
        },
      },
      ...widths.map(([i, px]) => ({
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: 'COLUMNS',
            startIndex: i,
            endIndex: i + 1,
          },
          properties: {
            pixelSize: px,
            hiddenByUser: i === SHEET_COL.qr && !perMember,
          },
          fields: 'pixelSize,hiddenByUser',
        },
      })),
      {
        updateBorders: {
          range: rowsRange(first - 1, first),
          top: line,
          bottom: line,
          left: line,
          right: line,
        },
      },
    ];

    if (c.entries.length > 0) {
      const end = first + c.entries.length;
      requests.push(
        {
          updateCells: {
            start: { sheetId, rowIndex: first, columnIndex: 0 },
            rows: c.entries.map((e) => ({
              values: Array.from({ length: lastCol }, () => ({
                userEnteredFormat: {
                  backgroundColor: bg[e.status],
                  verticalAlignment: 'MIDDLE',
                  wrapStrategy: 'CLIP',
                },
              })),
            })),
            fields:
              'userEnteredFormat(backgroundColor,verticalAlignment,wrapStrategy)',
          },
        },
        {
          updateBorders: {
            range: rowsRange(first, end),
            top: line,
            bottom: line,
            left: line,
            right: line,
            innerVertical: line,
            innerHorizontal: line,
          },
        },
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: first,
              endRowIndex: end,
              ...col(SHEET_COL.amount),
            },
            cell: {
              userEnteredFormat: {
                numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' },
              },
            },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
      );
      if (auto) {
        requests.push({
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: first,
              endRowIndex: end,
              ...col(SHEET_COL.status),
            },
            cell: {
              userEnteredFormat: {
                numberFormat: { type: 'NUMBER', pattern: '#,##0"đ"' },
              },
            },
            fields: 'userEnteredFormat.numberFormat',
          },
        });
      }
      requests.push(
        // Xác nhận tay: hai cột trạng thái là ô tick — "Tôi đã chuyển" thành viên tick, "Chủ nhóm đã nhận" hệ thống điền (khoá).
        ...(auto ? [] : [SHEET_COL.tick, SHEET_COL.status]).flatMap((ci) => [
          {
            setDataValidation: {
              range: {
                sheetId,
                startRowIndex: first,
                endRowIndex: end,
                ...col(ci),
              },
              rule: { condition: { type: 'BOOLEAN' }, strict: true },
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: first,
                endRowIndex: end,
                ...col(ci),
              },
              cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } },
              fields: 'userEnteredFormat.horizontalAlignment',
            },
          },
        ]),
      );
      if (perMember) {
        requests.push({
          updateCells: {
            start: { sheetId, rowIndex: first, columnIndex: SHEET_COL.qr },
            rows: c.entries.map((e) => ({
              values: [
                e.status !== GroupCollectionEntryStatus.paid
                  ? {
                      userEnteredFormat: {
                        ...linkFormat(collectQrPageUrl(go.token, e.code))
                          .userEnteredFormat,
                        horizontalAlignment: 'CENTER',
                      },
                    }
                  : {},
              ],
            })),
            fields: 'userEnteredFormat(textFormat,horizontalAlignment)',
          },
        });
      }
    }
    await this.sheets.batchUpdate(fileId, requests);
    if (auto) return;

    // Nhớ giá trị ô tick vừa ghi — lần đọc sau chỉ coi là thành viên tick khi ô khác giá trị này.
    for (const value of [true, false]) {
      const ids = c.entries
        .filter(
          (e) =>
            (e.status !== GroupCollectionEntryStatus.pending) === value &&
            e.sheetTick !== value,
        )
        .map((e) => e.id);
      if (ids.length > 0) {
        await this.prisma.groupCollectionEntry.updateMany({
          where: { id: { in: ids } },
          data: { sheetTick: value },
        });
      }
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
    for (const p of await this.sheets.protectedRanges(
      fileId,
      COLLECTION_SHEET_GRID_ID,
    )) {
      const open = p.unprotectedRanges ?? [];
      if (open.length === 1 && open[0].startColumnIndex === SHEET_COL.tick)
        continue;
      requests.push({
        updateProtectedRange: {
          protectedRange: {
            protectedRangeId: p.protectedRangeId,
            unprotectedRanges: [tickRange],
          },
          fields: 'unprotectedRanges',
        },
      });
    }
    if (requests.length > 0) await this.sheets.batchUpdate(fileId, requests);
    this.checkedLegacyTab.add(fileId);
  }

  /** "2× Cacao Kem Muối, 1× Cà Phê Bơ" — chỉ tên món, không kèm tuỳ chọn, để mỗi người gọn một dòng. */
  private async itemsByParticipant(
    participantIds: string[],
  ): Promise<Map<string, string>> {
    if (participantIds.length === 0) return new Map();
    const items = await this.prisma.groupOrderParticipantItem.findMany({
      where: { participantId: { in: participantIds } },
      select: {
        participantId: true,
        quantity: true,
        product: { select: { name: true } },
      },
    });
    const out = new Map<string, string>();
    for (const it of items) {
      const name = `${it.quantity}× ${it.product.name.trim()}`;
      const prev = out.get(it.participantId);
      out.set(it.participantId, prev ? `${prev}, ${name}` : name);
    }
    return out;
  }

  private async createEntry(
    collectionId: string,
    participantId: string,
    name: string,
    amount: number,
  ) {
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
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002';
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
      throw new NotFoundException({
        code: 'GROUP_ORDER_NOT_FOUND',
        message: 'Không tìm thấy đơn nhóm.',
      });
    }
    return go;
  }

  private loadCollection(
    groupOrderId: string,
  ): Promise<CollectionWithEntries | null> {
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
      throw new NotFoundException({
        code: 'GROUP_COLLECTION_ENTRY_NOT_FOUND',
        message: 'Không tìm thấy khoản thu.',
      });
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
      confirmedBy: e.confirmedBy as 'host' | 'auto' | null,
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
        /** Chủ nhóm đã nối webhook SePay — tiền vào tự chuyển "Đã nhận". */
        autoConfirm,
        orderPaymentCode: go.order?.paymentCode ?? null,
        totalAmount: entries.reduce((s, e) => s + e.amount, 0),
        collectedAmount: paid.reduce((s, e) => s + e.amount, 0),
        paidCount: paid.length,
        entries,
        sheetUrl: c.sheetUrl,
        sheetWithQr: c.sheetWithQr,
        sheetQrMode: c.sheetQrMode as SheetQrMode,
        sheetDeletedAt: c.sheetDeletedAt?.toISOString() ?? null,
        updatedAt: c.updatedAt.toISOString(),
      },
    };
  }
}
