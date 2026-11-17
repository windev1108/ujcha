import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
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
import { buildWalletQr, isWalletCode, normalizeVnPhone, normalizeWalletQr } from '../../helper/wallet';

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

const WEBHOOK_MATCH_WINDOW_DAYS = 30;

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupOrders: GroupOrderService,
    private readonly gateway: GroupOrderGateway,
  ) { }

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
      hasWalletQr: !!p.walletQr,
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
    if (isWalletCode(p.bankCode)) {
      fail(
        'GROUP_COLLECTION_WALLET_NO_WEBHOOK',
        'Ví điện tử chưa hỗ trợ tự xác nhận — chủ nhóm xác nhận tay.',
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
          gte: new Date(
            Date.now() - WEBHOOK_MATCH_WINDOW_DAYS * 24 * 60 * 60 * 1000,
          ),
        },
        entries: { some: { status: { not: GroupCollectionEntryStatus.paid } } },
      },
      include: { entries: true, groupOrder: { select: { token: true } } },
    });
    for (const c of collections) {
      if (!supportsSepayWebhook(c.bankCode)) continue;
      if (isWalletCode(c.bankCode) || !supportsSepayWebhook(c.bankCode))
        continue;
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
    if (isWalletCode(c.bankCode) || !supportsSepayWebhook(c.bankCode))
      return false;
    const p = await this.prisma.hostPayoutProfile.findUnique({
      where: { userId: c.hostUserId },
      select: { webhookToken: true, webhookSecret: true },
    });
    return !!(p?.webhookToken && p.webhookSecret);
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
    input: {
      bankCode: string;
      accountNumber: string;
      accountName: string;
      walletQr?: string;
    },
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
    const wallet = isWalletCode(bankCode);
    let accountNumber = input.accountNumber.replace(/\s+/g, '');
    let walletQr: string | null = null;
    if (!bankCode)
      fail(
        'GROUP_COLLECTION_BANK_REQUIRED',
        'Vui lòng chọn ngân hàng hoặc ví.',
      );
    if (wallet) {
      const phone = normalizeVnPhone(accountNumber);
      if (!phone)
        fail('GROUP_COLLECTION_PHONE_INVALID', 'Số điện thoại không hợp lệ.');
      accountNumber = phone;
      walletQr = await this.resolveWalletQr(go, bankCode, input.walletQr);
    } else {
      if (!isSepayBankCode(bankCode))
        fail(
          'GROUP_COLLECTION_BANK_UNSUPPORTED',
          'Ngân hàng này chưa được hỗ trợ.',
        );
      if (!/^[0-9A-Za-z]{4,30}$/.test(accountNumber)) {
        fail('GROUP_COLLECTION_ACCOUNT_INVALID', 'Số tài khoản không hợp lệ.');
      }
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
        create: {
          userId: go.hostUserId,
          bankCode,
          accountNumber,
          accountName,
          walletQr,
        },
        update: { bankCode, accountNumber, accountName, walletQr },
      }),
      this.prisma.groupCollection.upsert({
        where: { groupOrderId: go.id },
        create: {
          groupOrderId: go.id,
          hostUserId: go.hostUserId,
          bankCode,
          accountNumber,
          accountName,
          walletQr,
        },
        update: { bankCode, accountNumber, accountName, walletQr },
      }),
    ]);
    await this.syncEntries(token);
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

  /** Chủ nhóm xoá phòng thu tiền cùng các khoản thu. Muốn thu lại thì mở phòng mới. */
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
      select: { id: true },
    });
    if (!collection) return this.broadcast(token);

    // Xoá bảng trước: lỗi thì dừng để chủ nhóm thử lại, không để sót bảng công khai không ai quản lý.
    await this.prisma.groupCollection.delete({ where: { id: collection.id } });
    return this.broadcast(token);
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
    return view;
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

  private async resolveWalletQr(
    go: { id: string; hostUserId: string },
    bankCode: string,
    uploaded?: string,
  ): Promise<string> {
    if (uploaded?.trim()) {
      const qr = normalizeWalletQr(uploaded.trim(), bankCode);
      if (!qr)
        fail(
          'GROUP_COLLECTION_WALLET_QR_INVALID',
          'Không đọc được QR hoặc QR này không phải của ví đã chọn. Hãy tải đúng ảnh QR "Nhận tiền" của ví đó.',
        );
      return qr;
    }
    const [room, profile] = await Promise.all([
      this.prisma.groupCollection.findUnique({
        where: { groupOrderId: go.id },
        select: { bankCode: true, walletQr: true },
      }),
      this.prisma.hostPayoutProfile.findUnique({
        where: { userId: go.hostUserId },
        select: { bankCode: true, walletQr: true },
      }),
    ]);
    const saved = [room, profile].find(
      (s) => s?.bankCode === bankCode && s.walletQr,
    )?.walletQr;
    const checked = saved ? normalizeWalletQr(saved, bankCode) : null;
    if (!checked)
      fail(
        'GROUP_COLLECTION_WALLET_QR_REQUIRED',
        'Vui lòng tải ảnh QR nhận tiền của ví.',
      );
    return checked;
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
    if (!c) return { canOpen, collection: null };
    const wallet = isWalletCode(c.bankCode) && !!c.walletQr;
    const entries = c.entries.map((e) => {
      const content = transferContent(e.code, e.name);
      return {
        id: e.id,
        participantId: e.participantId,
        name: e.name,
        amount: Number(e.amount),
        code: e.code,
        transferContent: content,
        qrPayload: wallet
          ? buildWalletQr(c.walletQr!, Number(e.amount), content)
          : null,
        status: e.status,
        claimedAt: e.claimedAt?.toISOString() ?? null,
        paidAt: e.paidAt?.toISOString() ?? null,
        confirmedBy: e.confirmedBy as 'host' | 'auto' | null,
      };
    });
    const paid = entries.filter((e) => e.status === 'paid');
    return {
      canOpen,
      collection: {
        id: c.id,
        bankCode: c.bankCode,
        accountNumber: c.accountNumber,
        accountName: c.accountName,
        /** QR tĩnh dùng khi vào link chung (không có mã thành viên). */
        qrPayload: wallet ? buildWalletQr(c.walletQr!) : null,
        /** Chủ nhóm đã nối webhook SePay — tiền vào tự chuyển "Đã nhận". */
        autoConfirm,
        orderPaymentCode: go.order?.paymentCode ?? null,
        totalAmount: entries.reduce((s, e) => s + e.amount, 0),
        collectedAmount: paid.reduce((s, e) => s + e.amount, 0),
        paidCount: paid.length,
        entries,
        updatedAt: c.updatedAt.toISOString(),
      },
    };
  }
}
