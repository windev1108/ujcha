import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  GroupOrderStatus,
  OrderStatus,
  OrderType,
  PaymentStatus,
  PointSource,
  Prisma,
} from '@prisma/client';
import {
  computeFinalPrice,
  effectiveBasePrice,
  normalizeInlineToppings,
  resolveDiscountPercent,
} from '../../helper/utils';
import { OrdersGateway } from '../events/orders.gateway';
import { NotificationService } from '../notification/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type {
  AdminListGroupOrdersQueryDto,
  CreateGroupOrderDto,
  GroupOrderItemDto,
  JoinGroupOrderDto,
} from './dto/group-order.dto';
import { MailService } from '../mail/mail.service';
import { StoreStatusService } from '../store/store-status.service';
import {
  OrderService,
  validateOptionsAndSurcharge,
} from '../order/order.service';
import { PointService } from '../point/point.service';
import { ChatService } from '../chat/chat.service';
import {
  GroupPromoConfigService,
  type UpdateGroupOrderSettingsInput,
} from '../group-promo/group-promo-config.service';
import {
  withSharedGroupDiscount,
  computeGroupPricing,
} from '../group-promo/group-promo.pricing';
import type {
  GroupPricing,
  GroupPromoConfig,
  HostRewardCandidate,
} from '../group-promo/group-promo.types';
import { participantItemsSubtotal } from '../group-promo/group-promo.orders';
import {
  isRewardEligibleProduct,
  resolveStandardDrinkOptions,
} from '../group-promo/group-reward-drink';
import {
  allocateFreeUpgradeLines,
  FreeUpgradeService,
  LineFree,
  PromoLine,
  sizeDeltaOf,
} from '../free-upgrade/free-upgrade.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOST_REWARD_NOTE = '[Ly thưởng chủ nhóm 0đ]';

type PricingGroupInput = {
  id: string;
  hostUserId: string;
  paymentMode: string;
  participants: Array<{
    id: string;
    isHost: boolean;
    joinedAt: Date;
    items: Array<{
      id: string;
      productId: string;
      unitPrice: Prisma.Decimal;
      quantity: number;
      selectedOptions: Prisma.JsonValue;
      toppingsJson: Prisma.JsonValue;
    }>;
  }>;
  orderId: string | null;
  promoConfigSnapshot: Prisma.JsonValue | null;
  shippingFee: Prisma.Decimal | number;
  shippingFeeMode: string;
};

function generateShortToken(): string {
  return randomBytes(9).toString('base64url').slice(0, 12);
}

interface SetFulfillmentInput {
  type: string;
  addressId?: string;
  inlineAddress?: { fullAddress: string; lat: number; lng: number };
  tableId?: string;
  pickupTime?: string;
  shippingFee?: number;
  paymentType?: string;
  shippingFeeMode?: string;
  scheduledDeliveryTime?: string | null;
}
type GroupPricingWithUpgrade = GroupPricing & {
  freeUpgradeDiscount: number;
  freeUpgradeName: string | null;
  freeByItem: Record<string, LineFree>;
  participants: Array<
    GroupPricing['participants'][number] & { freeUpgradeShare: number }
  >;
};

type GroupOrderFull = Prisma.GroupOrderGetPayload<{
  include: ReturnType<GroupOrderService['fullInclude']>;
}>;
type GroupOrderWithItems = Prisma.GroupOrderGetPayload<{
  include: { participants: { include: { items: true } } };
}>;
@Injectable()
export class GroupOrderService {
  private readonly logger = new Logger(GroupOrderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ordersGateway: OrdersGateway,
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
    private readonly storeStatus: StoreStatusService,
    private readonly orderService: OrderService,
    private readonly pointService: PointService,
    private readonly chatService: ChatService,
    private readonly promoConfig: GroupPromoConfigService,
    private readonly freeUpgrade: FreeUpgradeService,
  ) { }

  private fullInclude() {
    return {
      participants: {
        include: {
          user: { select: { id: true, name: true, avatar: true } },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  nameTranslation: true,
                  imageUrls: true,
                  price: true,
                  optionGroups: true,
                },
              },
            },
          },
        },
        orderBy: { joinedAt: 'asc' as const },
      },
      address: { select: { id: true, fullAddress: true } },
      table: { select: { id: true, name: true, area: true } },
      order: {
        select: {
          id: true,
          paymentCode: true,
          status: true,
          discountAmount: true,
        },
      },
    } satisfies Prisma.GroupOrderInclude;
  }

  /**
   * Giá do backend tính là nguồn sự thật cho UI. Nhóm đang thu thập món dùng cấu hình
   * hiện hành (admin sửa là thấy ngay); cấu hình chỉ được chốt vào snapshot khi tạo đơn,
   * và từ đó đơn dùng bảng giá đã lưu để lịch sử không đổi.
   */
  private async computePricing(
    go: PricingGroupInput,
    config?: GroupPromoConfig,
    fixedGroupDiscount?: number,
  ): Promise<GroupPricingWithUpgrade> {
    const cfg =
      config ??
      (go.orderId
        ? await this.promoConfig.resolveForGroup(go.promoConfigSnapshot)
        : await this.promoConfig.getLivePromoConfig());
    const reward =
      fixedGroupDiscount === undefined
        ? await this.hostRewardInputs(go, cfg)
        : { candidates: [], limitReached: false };
    const pricing = computeGroupPricing({
      participants: go.participants.map((p) => ({
        id: p.id,
        isHost: p.isHost,
        joinedAt: p.joinedAt.toISOString(),
        subtotal: participantItemsSubtotal(p.items),
      })),
      config: cfg,
      shippingFee: Number(go.shippingFee ?? 0),
      shippingFeeMode: go.shippingFeeMode,
      now: new Date(),
      hostRewardCandidates: reward.candidates,
      hostRewardLimitReached: reward.limitReached,
      fixedGroupDiscount,
    });
    return this.withFreeUpgrades(go, pricing, fixedGroupDiscount === undefined);
  }

  private async withFreeUpgrades(
    go: PricingGroupInput,
    base: GroupPricing,
    enabled: boolean,
  ): Promise<GroupPricingWithUpgrade> {
    const promos = enabled ? await this.freeUpgrade.listLiveFor('group') : [];
    const none = (): GroupPricingWithUpgrade => ({
      ...base,
      freeUpgradeDiscount: 0,
      freeUpgradeName: null,
      freeByItem: {},
      participants: base.participants.map((r) => ({
        ...r,
        freeUpgradeShare: 0,
      })),
    });
    if (promos.length === 0) return none();

    const parts = [...go.participants].sort(
      (a, b) => a.joinedAt.getTime() - b.joinedAt.getTime(),
    );
    const productIds = [
      ...new Set(parts.flatMap((p) => p.items.map((i) => i.productId))),
    ];
    if (productIds.length === 0) return none();
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, optionGroups: true },
    });
    const optionGroupsOf = new Map(products.map((p) => [p.id, p.optionGroups]));

    const groups: PromoLine[][] = parts.map((p) =>
      p.items.map((i) => {
        const og = optionGroupsOf.get(i.productId);
        const toppingPrices = (
          Array.isArray(i.toppingsJson)
            ? (i.toppingsJson as Array<{ price?: number }>)
            : []
        ).map((t) => Number(t?.price) || 0);
        let sizeDelta = 0;
        try {
          sizeDelta = sizeDeltaOf(
            og,
            validateOptionsAndSurcharge(
              og,
              i.selectedOptions as Record<string, string>,
            ).details,
          );
        } catch {
          // Tuỳ chọn đã đổi sau khi thêm món → không áp ưu đãi cho món này.
        }
        return {
          quantity: i.quantity,
          unitPrice:
            Number(i.unitPrice) + toppingPrices.reduce((s, x) => s + x, 0),
          sizeDelta,
          toppingPrices,
        };
      }),
    );

    const lines = allocateFreeUpgradeLines(groups, promos);
    const shares = lines.map((g) => g.reduce((s, x) => s + x.total, 0));
    const shareOf = new Map(parts.map((p, i) => [p.id, shares[i]]));
    const freeByItem: Record<string, LineFree> = {};
    parts.forEach((p, pi) =>
      p.items.forEach((it, ii) => {
        freeByItem[it.id] = lines[pi][ii];
      }),
    );

    return {
      ...base,
      freeUpgradeDiscount: shares.reduce((s, x) => s + x, 0),
      freeUpgradeName: promos[0]?.name ?? null,
      freeByItem,
      participants: base.participants.map((r) => {
        const f = shareOf.get(r.participantId) ?? 0;
        return {
          ...r,
          freeUpgradeShare: f,
          contribution: Math.max(0, r.contribution - f),
        };
      }),
    };
  }

  /**
   * Các món của host đủ làm ly thưởng: thuộc danh sách admin chọn và giá niêm yết size
   * tiêu chuẩn ≤ trần. Giá trị miễn phí = giá 1 ly tiêu chuẩn; phần upsize và topping
   * host chọn thêm vẫn tính tiền.
   */
  private async hostRewardInputs(
    go: PricingGroupInput,
    cfg: GroupPromoConfig,
  ): Promise<{ candidates: HostRewardCandidate[]; limitReached: boolean }> {
    const rc = cfg.hostReward;
    const items = go.participants.find((p) => p.isHost)?.items ?? [];
    if (!rc.isEnabled || items.length === 0) {
      return { candidates: [], limitReached: false };
    }
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.productId))] } },
      select: {
        id: true,
        categoryId: true,
        isAvailable: true,
        isSoldOut: true,
        price: true,
        pricingMode: true,
        autoPrice: true,
        optionGroups: true,
      },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    const rules = {
      eligibleProductIds: rc.eligibleProductIds,
      eligibleCategoryIds: rc.eligibleCategoryIds,
      maxRetailPrice: rc.maxRetailPrice,
    };
    const candidates: HostRewardCandidate[] = [];
    for (const item of items) {
      const p = byId.get(item.productId);
      if (!p) continue;
      try {
        const standard = resolveStandardDrinkOptions(
          p.optionGroups,
          undefined,
        ).surcharge;
        const retailPrice = Number(effectiveBasePrice(p)) + standard;
        if (!isRewardEligibleProduct({ ...p, retailPrice }, rules)) continue;
        const selected = Number(
          validateOptionsAndSurcharge(
            p.optionGroups,
            item.selectedOptions as Record<string, string> | undefined,
          ).surcharge,
        );
        candidates.push({
          itemId: item.id,
          productId: item.productId,
          standardUnitPrice: Number(item.unitPrice) - selected + standard,
        });
      } catch {
        // Tuỳ chọn sản phẩm đã đổi sau khi thêm món → món này không làm ly thưởng được.
      }
    }

    let limitReached = false;
    if (candidates.length > 0 && rc.maxRewardsPerHostPer30Days > 0) {
      const recent = await this.prisma.groupHostReward.count({
        where: {
          userId: go.hostUserId,
          groupOrderId: { not: go.id },
          status: { not: 'revoked' },
          createdAt: { gte: new Date(Date.now() - 30 * DAY_MS) },
        },
      });
      limitReached = recent >= rc.maxRewardsPerHostPer30Days;
    }
    return { candidates, limitReached };
  }

  private async serialize(go: GroupOrderFull) {
    const snapshot = go.pricingSnapshot as unknown as GroupPricing | null;
    const pricing = snapshot
      ? withSharedGroupDiscount(snapshot)
      : await this.computePricing(
        go,
        undefined,
        go.order ? Number(go.order.discountAmount) : undefined,
      );
    const byParticipant = new Map(
      pricing.participants.map((r) => [r.participantId, r]),
    );

    return {
      id: go.id,
      token: go.token,
      status: go.status,
      paymentMode: go.paymentMode,
      paymentType: go.paymentType ?? 'cash',
      type: go.type,
      shippingFee: go.shippingFee ? Number(go.shippingFee) : 0,
      shippingFeeMode: (go.shippingFeeMode as 'split' | 'host_pays') ?? 'split',
      note: go.note,
      expiresAt: go.expiresAt,
      createdAt: go.createdAt,
      address: go.address,
      table: go.table,
      orderId: go.orderId,
      order: go.order
        ? {
          id: go.order.id,
          paymentCode: go.order.paymentCode,
          status: go.order.status,
        }
        : null,
      pricing,
      pricingFinal: go.pricingSnapshot != null,
      participants: go.participants.map((p) => {
        const row = byParticipant.get(p.id);
        return {
          id: p.id,
          userId: p.userId,
          name: p.user?.name ?? p.guestName ?? 'Khach',
          avatar: p.user?.avatar ?? null,
          isHost: p.isHost,
          isReady: p.isReady,
          paymentStatus: p.paymentStatus,
          paymentType: p.paymentType,
          paymentQrToken: p.paymentQrToken,
          paidAt: p.paidAt,
          joinedAt: p.joinedAt,
          subtotal: row?.itemsSubtotal ?? participantItemsSubtotal(p.items),
          hostRewardShare: row?.hostRewardShare ?? 0,
          groupDiscountShare: row?.groupDiscountShare ?? 0,
          shippingShare: row?.shippingShare ?? 0,
          contribution: row?.contribution ?? participantItemsSubtotal(p.items),
          isEligible: row?.isEligible ?? false,
          amountDue: p.amountDue != null ? Number(p.amountDue) : null,
          freeUpgradeShare:
            (row as { freeUpgradeShare?: number } | undefined)
              ?.freeUpgradeShare ?? 0,
          items: p.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            product: item.product,
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice),
            selectedOptions: item.selectedOptions,
            toppings: item.toppingsJson,
            note: item.note,
            freeUpgrade: (pricing as { freeByItem?: Record<string, LineFree> })
              .freeByItem?.[item.id] ?? { total: 0, upsize: 0, topping: 0 },
          })),
        };
      }),
    };
  }

  async recoverHostSession(token: string, userId: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      select: {
        hostUserId: true,
        participants: {
          where: { isHost: true },
          take: 1,
          select: { id: true, sessionToken: true },
        },
      },
    });
    if (!go) {
      throw new NotFoundException({ message: 'Không tìm thấy đơn nhóm.', code: 'GROUP_ORDER_NOT_FOUND' });
    }
    const host = go.participants[0];
    if (go.hostUserId !== userId || !host) {
      throw new ForbiddenException({ message: 'Bạn không phải chủ nhóm.', code: 'GROUP_ORDER_NOT_HOST' });
    }
    return { sessionToken: host.sessionToken, participantId: host.id };
  }

  async create(hostUserId: string, dto: CreateGroupOrderDto) {
    // One active group order per host — return the existing one instead of creating a duplicate.
    const existing = await this.prisma.groupOrder.findFirst({
      where: {
        hostUserId,
        status: 'collecting',
        expiresAt: { gt: new Date() },
      },
      include: this.fullInclude(),
    });
    if (existing) {
      const hostParticipant = existing.participants.find((p) => p.isHost);
      if (
        dto.deviceId &&
        hostParticipant &&
        !(hostParticipant as any).deviceId
      ) {
        await this.prisma.groupOrderParticipant
          .update({
            where: { id: hostParticipant.id },
            data: { deviceId: dto.deviceId },
          })
          .catch(() => { });
      }
      return {
        ...(await this.serialize(existing)),
        hostSessionToken: hostParticipant?.sessionToken ?? '',
        hostParticipantId: hostParticipant?.id ?? null,
      };
    }
    await this.storeStatus.assertOpenForOrders();

    const token = generateShortToken();
    const sessionToken = randomUUID();
    const cfg = await this.promoConfig.getSettings();
    const expiresAt = new Date(
      Date.now() + (cfg.expiryMinutes ?? 120) * 60 * 1000,
    );
    const go = await this.prisma.groupOrder.create({
      data: {
        token,
        hostUserId,
        paymentMode: dto.paymentMode as any,
        type: dto.type as any,
        addressId: dto.addressId ?? null,
        tableId: dto.tableId ?? null,
        pickupTime: dto.pickupTime ? new Date(dto.pickupTime) : null,
        shippingFee: dto.shippingFee
          ? new Prisma.Decimal(dto.shippingFee)
          : new Prisma.Decimal(0),
        scheduledDeliveryTime: dto.scheduledDeliveryTime ?? null,
        note: dto.note ?? null,
        expiresAt,
        participants: {
          create: {
            userId: hostUserId,
            sessionToken,
            isHost: true,
            deviceId: dto.deviceId ?? null,
          },
        },
      },
      include: this.fullInclude(),
    });

    const hostParticipant = go.participants.find((p) => p.isHost);
    return {
      ...(await this.serialize(go)),
      hostSessionToken: sessionToken,
      hostParticipantId: hostParticipant?.id ?? null,
    };
  }

  async findByToken(token: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    if (!go) throw new NotFoundException('Khong tim thay don nhom.');

    const isExpired =
      go.expiresAt < new Date() &&
      (go.status === GroupOrderStatus.collecting ||
        go.status === GroupOrderStatus.locked);

    if (isExpired) {
      const cancelled = await this.prisma.groupOrder.update({
        where: { id: go.id },
        data: { status: GroupOrderStatus.cancelled },
        include: this.fullInclude(),
      });
      void this.chatService
        .closeRoomForGroupOrder(go.id)
        .catch((err: unknown) => this.logger.error(err));
      return await this.serialize(cancelled);
    }

    return await this.serialize(go);
  }

  async findActiveByUser(userId: string) {
    const rows = await this.prisma.groupOrder.findMany({
      where: {
        hostUserId: userId,
        status: { notIn: ['completed', 'cancelled'] },
        expiresAt: { gt: new Date() },
        orderId: null, // Hide once an order has been placed (bank_transfer locks order immediately)
      },
      select: {
        token: true,
        type: true,
        status: true,
        expiresAt: true,
        paymentMode: true,
        _count: { select: { participants: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      token: r.token,
      type: r.type,
      status: r.status,
      expiresAt: r.expiresAt.toISOString(),
      paymentMode: r.paymentMode,
      participantCount: r._count.participants,
    }));
  }

  async adminFindByToken(token: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    if (!go) throw new NotFoundException('Không tìm thấy đơn nhóm.');
    return await this.serialize(go);
  }

  async adminUpdateStatus(token: string, status: string) {
    const go = await this.prisma.groupOrder.update({
      where: { token },
      data: { status: status as GroupOrderStatus },
      include: this.fullInclude(),
    });
    return await this.serialize(go);
  }

  async adminDelete(token: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      select: { id: true, orderId: true },
    });
    if (!go) throw new NotFoundException('Không tìm thấy đơn nhóm.');

    await this.prisma.groupOrder.delete({ where: { id: go.id } });
    await this.chatService
      .closeRoomForGroupOrder(go.id)
      .catch((err: unknown) => this.logger.error(err));
  }

  async findAllForAdmin(q: AdminListGroupOrdersQueryDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;

    const createdAt: Prisma.DateTimeFilter = {};
    if (q.from)
      createdAt.gte = new Date(`${q.from.slice(0, 10)}T00:00:00+07:00`);
    if (q.to) {
      const end = new Date(`${q.to.slice(0, 10)}T00:00:00+07:00`);
      end.setDate(end.getDate() + 1);
      createdAt.lt = end; // inclusive hết ngày "to"
    }

    const search = q.search?.trim();

    const where: Prisma.GroupOrderWhereInput = {
      ...(q.status && { status: q.status as GroupOrderStatus }),
      ...(q.paymentMode && { paymentMode: q.paymentMode as any }),
      ...(q.type && { type: q.type as OrderType }),
      ...(q.paymentType && { paymentType: q.paymentType as any }),
      ...(Object.keys(createdAt).length > 0 && { createdAt }),
      ...(search && {
        OR: [
          { token: { contains: search, mode: 'insensitive' } },
          {
            participants: {
              some: {
                isHost: true,
                OR: [
                  { guestName: { contains: search, mode: 'insensitive' } },
                  { user: { name: { contains: search, mode: 'insensitive' } } },
                ],
              },
            },
          },
        ],
      }),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.groupOrder.findMany({
        where,
        select: {
          id: true,
          token: true,
          status: true,
          paymentMode: true,
          paymentType: true,
          type: true,
          expiresAt: true,
          createdAt: true,
          _count: { select: { participants: true } },
          participants: {
            where: { isHost: true },
            take: 1,
            select: { user: { select: { name: true } }, guestName: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.groupOrder.count({ where }),
    ]);

    return {
      data: rows.map((r) => ({
        id: r.id,
        token: r.token,
        status: r.status,
        paymentMode: r.paymentMode,
        paymentType: r.paymentType ?? 'cash',
        type: r.type,
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
        participantCount: r._count.participants,
        hostName:
          r.participants[0]?.user?.name ?? r.participants[0]?.guestName ?? null,
      })),
      total,
      page,
      pageSize,
    };
  }

  async dissolveGroupOrder(token: string, sessionToken: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: true },
    });
    if (!go) throw new NotFoundException('Không tìm thấy đơn nhóm.');
    if (go.status !== 'collecting') {
      throw new BadRequestException({
        message: 'Chỉ có thể giải tán khi đơn nhóm đang thu thập.',
        code: 'GROUP_ORDER_NOT_COLLECTING',
      });
    }
    const host = go.participants.find(
      (p) => p.isHost && p.sessionToken === sessionToken,
    );
    if (!host)
      throw new ForbiddenException('Chỉ chủ nhóm mới có thể giải tán nhóm.');
    const updated = await this.prisma.groupOrder.update({
      where: { id: go.id },
      data: { status: GroupOrderStatus.cancelled },
      include: this.fullInclude(),
    });
    void this.chatService
      .closeRoomForGroupOrder(go.id)
      .catch((err: unknown) => this.logger.error(err));
    return await this.serialize(updated);
  }

  async leaveGroupOrder(token: string, sessionToken: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: { include: { user: true } } },
    });
    if (!go) throw new NotFoundException('Không tìm thấy đơn nhóm.');
    if (go.status !== 'collecting') {
      throw new BadRequestException({
        message: 'Không thể rời nhóm khi đơn đã khóa.',
        code: 'GROUP_ORDER_NOT_COLLECTING',
      });
    }
    const participant = go.participants.find(
      (p) => p.sessionToken === sessionToken,
    );
    if (!participant) throw new NotFoundException('Không tìm thấy thành viên.');
    if (participant.isHost)
      throw new ForbiddenException('Chủ nhóm không thể rời nhóm.');
    const leaverName = participant.user?.name ?? participant.guestName ?? '?';
    await this.prisma.groupOrderParticipant.delete({
      where: { id: participant.id },
    });
    const updated = await this.findByToken(token);
    return { leaverName, groupOrder: updated };
  }

  async kickParticipant(
    token: string,
    sessionToken: string,
    participantId: string,
  ) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: true },
    });
    if (!go) throw new NotFoundException('Không tìm thấy đơn nhóm.');
    if (go.status !== 'collecting') {
      throw new BadRequestException({
        message: 'Chỉ có thể xóa thành viên khi đơn nhóm đang thu thập.',
        code: 'GROUP_ORDER_NOT_COLLECTING',
      });
    }
    const host = go.participants.find(
      (p) => p.isHost && p.sessionToken === sessionToken,
    );
    if (!host)
      throw new ForbiddenException('Chỉ chủ nhóm mới có thể xóa thành viên.');
    const target = go.participants.find((p) => p.id === participantId);
    if (!target) throw new NotFoundException('Không tìm thấy thành viên.');
    if (target.isHost) throw new ForbiddenException('Không thể xóa chủ nhóm.');
    await this.prisma.groupOrderParticipant.delete({
      where: { id: participantId },
    });
    const updated = await this.findByToken(token);
    return { kicked: participantId, groupOrder: updated };
  }

  /**
   * BUGFIX v2: KHÔNG BAO GIỜ dùng deviceId để tra cứu/trả về session của
   * participant khác — kể cả khi guestName rỗng. Device fingerprint có thể
   * trùng giữa nhiều thiết bị/người dùng khác nhau (đặc biệt trong webview
   * Zalo/Facebook), nên bất kỳ hình thức "auto-resolve danh tính qua
   * deviceId" nào cũng có nguy cơ trả nhầm session, cart, sessionToken của
   * người lạ cho người khác. Định danh an toàn duy nhất là:
   *   1. userId khớp chính xác (JWT xác thực thật — không đoán)
   *   2. sessionToken lưu sẵn trong localStorage của chính trình duyệt đó
   * deviceId chỉ được LƯU LẠI để tham khảo/chống gian lận sau này, không
   * bao giờ dùng để trả về danh tính của người khác.
   */
  async join(token: string, userId: string | null, dto: JoinGroupOrderDto) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: true },
    });
    if (!go) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn nhóm.',
        code: 'GROUP_ORDER_NOT_FOUND',
      });
    }
    if (go.expiresAt < new Date()) {
      throw new BadRequestException({
        message: 'Đơn nhóm đã hết hạn.',
        code: 'GROUP_ORDER_EXPIRED',
      });
    }

    // Duy nhất cách resolve danh tính an toàn: userId khớp chính xác.
    if (userId) {
      const existing = go.participants.find((p) => p.userId === userId);
      if (existing) {
        if (dto.deviceId && !(existing as any).deviceId) {
          await this.prisma.groupOrderParticipant
            .update({
              where: { id: existing.id },
              data: { deviceId: dto.deviceId },
            })
            .catch(() => { });
        }
        return {
          sessionToken: existing.sessionToken,
          participantId: existing.id,
          alreadyJoined: true,
        };
      }
    }

    // Below here: participant mới — chỉ cho phép khi đang collecting
    if (go.status !== 'collecting') {
      throw new BadRequestException({
        message: 'Đơn nhóm không còn nhận thành viên mới.',
        code: 'GROUP_ORDER_NOT_COLLECTING',
      });
    }

    // Khách (chưa đăng nhập hoặc token đã hết hạn) BẮT BUỘC phải nhập tên —
    // không còn fallback âm thầm thành "Khách" nữa (xem bug 2).
    if (!userId && !dto.guestName?.trim()) {
      throw new BadRequestException({
        message: 'Vui lòng nhập tên để tham gia đơn nhóm.',
        code: 'GROUP_ORDER_GUEST_NAME_REQUIRED',
      });
    }

    const cfg = await this.promoConfig.getSettings();
    if (
      cfg.limitParticipants &&
      go.participants.length >= cfg.limitParticipants
    ) {
      throw new BadRequestException({
        message: `Đơn nhóm đã đủ ${cfg.limitParticipants} người, không thể tham gia thêm.`,
        code: 'GROUP_ORDER_FULL',
      });
    }

    const sessionToken = randomUUID();
    const newParticipant = await this.prisma.groupOrderParticipant.create({
      data: {
        groupOrderId: go.id,
        userId: userId ?? null,
        guestName: !userId ? dto.guestName!.trim() : null,
        sessionToken,
        isHost: false,
        deviceId: dto.deviceId ?? null,
      },
    });

    return {
      sessionToken,
      participantId: newParticipant.id,
      alreadyJoined: false,
    };
  }

  async updateItems(
    token: string,
    sessionToken: string,
    items: GroupOrderItemDto[],
  ) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (go.status !== 'collecting') {
      throw new BadRequestException('Khong the cap nhat mon khi don da khoa.');
    }

    const validItems = items.filter((i) => i.quantity > 0);
    const productIds = [...new Set(validItems.map((i) => i.productId))];
    const products = productIds.length
      ? await this.prisma.product.findMany({
        where: { id: { in: productIds } },
      })
      : [];
    const productById = new Map(products.map((p) => [p.id, p]));
    const globalDiscount = await this.getGlobalDiscount();

    // Tính và kiểm tra toàn bộ TRƯỚC khi xoá dữ liệu cũ của participant
    const rows: Prisma.GroupOrderParticipantItemCreateManyInput[] =
      validItems.map((item) => {
        const product = productById.get(item.productId);
        if (!product) {
          throw new BadRequestException(
            `San pham khong ton tai: ${item.productId}`,
          );
        }
        if (!product.isAvailable || product.isSoldOut) {
          throw new BadRequestException(
            `San pham khong con phuc vu: ${product.name}`,
          );
        }
        const baseRaw = effectiveBasePrice(product);
        if (Number(baseRaw.toString()) <= 0) {
          throw new BadRequestException({
            message: `Sản phẩm «${product.name}» chưa có giá.`,
            code: 'ORDER_PRODUCT_PRICE_INVALID',
          });
        }

        const discount = resolveDiscountPercent(
          product.discountPercent,
          globalDiscount,
        );
        const basePrice = computeFinalPrice(baseRaw, discount);
        const { surcharge, normalized } = validateOptionsAndSurcharge(
          product.optionGroups,
          item.selectedOptions,
        );

        // Topping: lấy tên và giá từ DB, bỏ qua giá client gửi
        const catalog = normalizeInlineToppings(product.toppings);
        const toppings = (
          (item.toppings ?? []) as Array<{ id?: string; toppingId?: string }>
        ).map((raw) => {
          const id = String(raw?.id ?? raw?.toppingId ?? '');
          const t = catalog.find((c) => c.id === id && c.isActive);
          if (!t) {
            throw new BadRequestException({
              message: 'Topping không tồn tại hoặc đã tắt.',
              code: 'GROUP_ORDER_TOPPING_INVALID',
            });
          }
          return {
            id: t.id,
            toppingId: t.id, // InventoryService đọc extra.toppingId
            name: t.name,
            price: t.price,
            nameTranslation: t.nameTranslation ?? {},
          };
        });

        return {
          participantId: participant.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: new Prisma.Decimal(basePrice).add(surcharge),
          selectedOptions: normalized,
          toppingsJson: toppings,
          note: item.note?.trim() ? item.note.trim().slice(0, 500) : null,
        };
      });

    await this.prisma.$transaction(async (tx) => {
      await tx.groupOrderParticipantItem.deleteMany({
        where: { participantId: participant.id },
      });
      if (rows.length > 0) {
        await tx.groupOrderParticipantItem.createMany({ data: rows });
      }
      await tx.groupOrderParticipant.update({
        where: { id: participant.id },
        data: { isReady: false },
      });
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async markReady(token: string, sessionToken: string) {
    const { participant } = await this.resolveParticipant(token, sessionToken);

    await this.prisma.groupOrderParticipant.update({
      where: { id: participant.id },
      data: { isReady: true },
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async lock(token: string, sessionToken: string) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost) {
      throw new ForbiddenException('Chi chu nhom moi co the khoa don.');
    }
    if (go.status !== 'collecting') {
      throw new BadRequestException('Don nhom khong o trang thai thu thap.');
    }
    await this.storeStatus.assertOpenForOrders();

    if ((go as any).paymentType === 'bank_transfer') {
      const goFull = await this.prisma.groupOrder.findUnique({
        where: { token },
        include: { participants: { include: { items: true } } },
      });

      const order = await this.createFinalOrder(
        goFull!,
        'bank_transfer',
        false,
      );

      if (go.paymentMode === 'host_pays') {
        const host = goFull!.participants.find((p) => p.isHost);
        if (host) {
          await this.prisma.groupOrderParticipant.update({
            where: { id: host.id },
            data: {
              paymentQrToken: await this.allocParticipantQrToken(),
              paymentType: 'bank_transfer',
            } as any,
          });
        }
      } else {
        for (const p of goFull!.participants.filter(
          (p) => p.items.length > 0,
        )) {
          await this.prisma.groupOrderParticipant.update({
            where: { id: p.id },
            data: {
              paymentQrToken: await this.allocParticipantQrToken(),
              paymentType: 'bank_transfer',
            } as any,
          });
        }
      }

      await this.prisma.groupOrder.update({
        where: { token },
        data: { status: GroupOrderStatus.locked, orderId: order.id },
      });
    } else {
      await this.prisma.groupOrder.update({
        where: { token },
        data: { status: GroupOrderStatus.locked },
      });
    }

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async checkoutHostPays(
    token: string,
    sessionToken: string,
    paymentType: string,
  ) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost) {
      throw new ForbiddenException('Chi chu nhom moi co the thanh toan.');
    }
    if (go.status !== 'locked') {
      throw new BadRequestException(
        'Don nhom phai duoc khoa truoc khi thanh toan.',
      );
    }
    if (go.paymentMode !== 'host_pays') {
      throw new BadRequestException('Don nhom nay khong phai che do host tra.');
    }

    await this.storeStatus.assertOpenForOrders();

    const goFull = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: {
        participants: {
          include: { items: true },
        },
      },
    });

    const order = await this.createFinalOrder(goFull!, paymentType as any);
    if (goFull?.id) {
      await this.chatService.closeRoomForGroupOrder(goFull?.id);
    }
    await this.prisma.groupOrder.update({
      where: { token },
      data: { status: GroupOrderStatus.completed, orderId: order.id },
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return { groupOrder: await this.serialize(updated!), order };
  }

  async initHostBankTransfer(token: string, sessionToken: string) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost)
      throw new ForbiddenException(
        'Chi chu nhom moi co the khoi tao thanh toan.',
      );
    if (go.status !== GroupOrderStatus.locked)
      throw new BadRequestException(
        'Don nhom phai duoc khoa truoc khi thanh toan.',
      );
    if (go.paymentMode !== 'host_pays')
      throw new BadRequestException('Chi ap dung cho don nhom chu tra.');
    if ((go as any).paymentType !== 'bank_transfer')
      throw new BadRequestException('Chi ap dung cho thanh toan chuyen khoan.');

    if (!(participant as any).paymentQrToken) {
      await this.prisma.groupOrderParticipant.update({
        where: { id: participant.id },
        data: { paymentQrToken: await this.allocParticipantQrToken() } as any,
      });
    }

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async initSplitPayment(
    token: string,
    sessionToken: string,
    paymentType: string,
  ) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (go.status !== 'locked') {
      throw new BadRequestException(
        'Don nhom phai duoc khoa de xac nhan thanh toan.',
      );
    }
    if (go.paymentMode !== 'split') {
      throw new BadRequestException(
        'Don nhom nay khong phai che do chia tien.',
      );
    }

    const updateData: any = {
      paymentType: paymentType as any,
    };

    if (paymentType === 'bank_transfer') {
      updateData.paymentQrToken = await this.allocParticipantQrToken();
    }

    await this.prisma.groupOrderParticipant.update({
      where: { id: participant.id },
      data: updateData,
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async confirmParticipantPaid(
    token: string,
    participantId: string,
    sessionToken: string,
  ) {
    const { go, participant: actor } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (go.status !== 'locked') {
      throw new BadRequestException(
        'Don nhom phai duoc khoa de xac nhan thanh toan.',
      );
    }

    const isConfirmingSelf = actor.id === participantId;
    const isHostConfirming = actor.isHost;

    if (!isConfirmingSelf && !isHostConfirming) {
      throw new ForbiddenException(
        'Ban khong co quyen xac nhan thanh toan cua nguoi khac.',
      );
    }

    const target = await this.prisma.groupOrderParticipant.findUnique({
      where: { id: participantId },
    });
    if (!target || target.groupOrderId !== go.id) {
      throw new NotFoundException('Khong tim thay thanh vien.');
    }

    // Bank transfer confirmations must come through the payment webhook, not manually
    if (target.paymentType === 'bank_transfer') {
      throw new BadRequestException(
        'Chuyen khoan duoc xac nhan tu dong khi nhan tien.',
      );
    }

    await this.prisma.groupOrderParticipant.update({
      where: { id: participantId },
      data: {
        paymentStatus: 'paid',
        paidAt: new Date(),
      },
    });

    const goCheck = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: {
        participants: { include: { items: true } },
      },
    });

    const withItems = goCheck!.participants.filter((p) => p.items.length > 0);
    const allPaid = withItems.every((p) => p.paymentStatus === 'paid');

    if (allPaid) {
      const firstParticipant = goCheck!.participants.find(
        (p) => p.paymentType != null,
      );
      const paymentType = firstParticipant?.paymentType ?? 'cash';
      // Cash is collected by the shipper on delivery — order stays unpaid until then
      const order = await this.createFinalOrder(
        goCheck!,
        paymentType as any,
        false,
      );
      await this.prisma.groupOrder.update({
        where: { token },
        data: { status: GroupOrderStatus.completed, orderId: order.id },
      });
    }

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async unlock(token: string, sessionToken: string) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost) {
      throw new ForbiddenException('Chi chu nhom moi co the mo khoa.');
    }
    if (go.status !== GroupOrderStatus.locked) {
      throw new BadRequestException('Don nhom chua duoc khoa.');
    }

    await this.prisma.groupOrder.update({
      where: { token },
      data: { status: GroupOrderStatus.collecting },
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  async setFulfillment(
    token: string,
    sessionToken: string,
    dto: SetFulfillmentInput,
  ) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost) {
      throw new ForbiddenException(
        'Chi chu nhom moi co the thiet lap giao hang.',
      );
    }
    if (go.status !== GroupOrderStatus.collecting) {
      throw new BadRequestException(
        'Chi co the thiet lap khi don nhom dang o trang thai thu thap.',
      );
    }

    const data: Prisma.GroupOrderUncheckedUpdateInput = {
      type: dto.type as OrderType,
      shippingFee: new Prisma.Decimal(dto.shippingFee ?? 0),
      ...(dto.shippingFeeMode !== undefined
        ? { shippingFeeMode: dto.shippingFeeMode }
        : {}),
      addressId: null,
      tableId: null,
      pickupTime: null,
      scheduledDeliveryTime: null,
      inlineFullAddress: null,
      inlineLat: null,
      inlineLng: null,
      ...(dto.paymentType ? { paymentType: dto.paymentType as any } : {}),
    };

    if (dto.type === 'delivery') {
      if (dto.addressId) {
        const addr = await this.prisma.address.findUnique({
          where: { id: dto.addressId },
        });
        if (!addr) throw new BadRequestException('Dia chi khong ton tai.');
        data.addressId = dto.addressId;
      } else if (dto.inlineAddress?.fullAddress?.trim()) {
        data.inlineFullAddress = dto.inlineAddress.fullAddress.trim();
        data.inlineLat = dto.inlineAddress.lat;
        data.inlineLng = dto.inlineAddress.lng;
      }
    }
    if (dto.type === 'table' && dto.tableId) {
      data.tableId = dto.tableId;
    }
    if (dto.type === 'pickup' && dto.pickupTime) {
      data.pickupTime = new Date(dto.pickupTime);
    }

    if (dto.type === 'delivery' && dto.scheduledDeliveryTime) {
      data.scheduledDeliveryTime = new Date(dto.scheduledDeliveryTime);
    }

    await this.prisma.groupOrder.update({ where: { token }, data });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return await this.serialize(updated!);
  }

  private async getGlobalDiscount(): Promise<number> {
    try {
      const cached = await this.redis.get<number>('ujcha:shop:globalDiscount');
      if (cached !== null) return cached;
      const settings = await this.prisma.shopSettings.findFirst();
      return settings?.globalDiscountPercent ?? 0;
    } catch {
      return 0;
    }
  }

  getConfig() {
    return this.promoConfig.getSettings();
  }

  getPublicConfig() {
    return this.promoConfig.getPublicSettings();
  }

  updateConfig(data: UpdateGroupOrderSettingsInput) {
    return this.promoConfig.updateSettings(data);
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async cleanupExpiredGroupOrders() {
    const expired = await this.prisma.groupOrder.findMany({
      where: {
        expiresAt: { lt: new Date() },
        status: { in: [GroupOrderStatus.collecting, GroupOrderStatus.locked] },
      },
      select: { id: true },
    });

    if (expired.length === 0) return;

    const ids = expired.map((g) => g.id);

    await this.prisma.groupOrder.updateMany({
      where: { id: { in: ids } },
      data: { status: GroupOrderStatus.cancelled },
    });

    // ← THÊM: đóng toàn bộ phòng chat + dọn ảnh Cloudinary cho các nhóm vừa hết hạn
    await Promise.allSettled(
      ids.map((id) => this.chatService.closeRoomForGroupOrder(id)),
    );

    this.logger.log(`Cleaned up ${ids.length} expired group order(s).`);
  }

  async autoConfirmParticipantPaid(participantId: string): Promise<{
    token: string;
    state: Awaited<ReturnType<typeof this.serialize>>;
    orderId: string | null;
  } | null> {
    const participant = await this.prisma.groupOrderParticipant.findUnique({
      where: { id: participantId },
      select: {
        id: true,
        paymentStatus: true,
        groupOrderId: true,
        userId: true,
        pointsReserved: true,
      },
    });
    if (!participant || (participant.paymentStatus as string) === 'paid')
      return null;

    const groupOrder = await this.prisma.groupOrder.findUnique({
      where: { id: participant.groupOrderId },
      select: { token: true, orderId: true },
    });
    if (!groupOrder) return null;
    const { token } = groupOrder;

    const claimed = await this.prisma.$transaction(
      async (tx) => {
        // Claim nguyên tử: chống 2 webhook trùng cùng trừ điểm 2 lần
        const res = await tx.groupOrderParticipant.updateMany({
          where: { id: participantId, paymentStatus: 'pending' as any },
          data: { paymentStatus: 'paid' as any, paidAt: new Date() },
        });
        if (res.count === 0) return false;

        // Chỉ còn tác dụng với nhóm đã khoá điểm trước khi bỏ điểm cho đơn nhóm —
        // đơn nhóm mới luôn có pointsReserved = 0.
        if (
          participant.userId &&
          participant.pointsReserved > 0 &&
          groupOrder.orderId
        ) {
          await this.pointService.spendReservedPointsTx(
            tx,
            participant.userId,
            participant.pointsReserved,
            { source: PointSource.order, referenceId: groupOrder.orderId },
          );
          await tx.groupOrderParticipant.update({
            where: { id: participantId },
            data: {
              pointsConsumed: participant.pointsReserved,
              pointsReserved: 0,
            },
          });
        }
        return true;
      },
      { timeout: 15000, maxWait: 10000 },
    );
    if (!claimed) return null;

    const goCheck = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: { include: { items: true } } },
    });
    if (!goCheck) return null;

    const allPaid = (() => {
      if (goCheck.status !== GroupOrderStatus.locked) return false;
      if ((goCheck as any).paymentMode === 'host_pays') {
        return goCheck.participants.some(
          (p) => p.isHost && (p.paymentStatus as string) === 'paid',
        );
      }
      const withItems = goCheck.participants.filter((p) => p.items.length > 0);
      return withItems.every((p) => (p.paymentStatus as string) === 'paid');
    })();

    const existingOrderId = (goCheck as any).orderId as string | null;
    let finalOrderId = existingOrderId;

    if (allPaid) {
      if (existingOrderId) {
        // Bank-transfer flow: order was pre-created at lock time — mark it paid
        // và trừ thật số điểm đã lock (nếu có).
        const preOrder = await this.prisma.order.findUnique({
          where: { id: existingOrderId },
          select: { userId: true, pointsReserved: true },
        });
        const reserved = preOrder?.pointsReserved ?? 0;

        await this.prisma.$transaction(
          async (tx) => {
            if (preOrder?.userId && reserved > 0) {
              await this.pointService.spendReservedPointsTx(
                tx,
                preOrder.userId,
                reserved,
                {
                  source: PointSource.order,
                  referenceId: existingOrderId,
                },
              );
            }
            await tx.order.update({
              where: { id: existingOrderId },
              data: {
                paymentStatus: PaymentStatus.paid,
                paidAt: new Date(),
                ...(preOrder?.userId && reserved > 0
                  ? { pointsConsumed: reserved, pointsReserved: 0 }
                  : {}),
              },
            });
          },
          { timeout: 15000, maxWait: 10000 },
        );

        await this.prisma.groupOrder.update({
          where: { token },
          data: { status: GroupOrderStatus.completed },
        });
      } else {
        // Legacy/cash flow: create order now
        const pt =
          goCheck.participants.find((p: any) => p.paymentType != null)
            ?.paymentType ?? 'cash';
        const order = await this.createFinalOrder(goCheck, pt as any, true);
        finalOrderId = order.id;
        await this.prisma.groupOrder.update({
          where: { token },
          data: { status: GroupOrderStatus.completed, orderId: order.id },
        });
      }
    }

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return {
      token,
      state: await this.serialize(updated!),
      orderId: finalOrderId,
    };
  }

  private async createFinalOrder(
    go: GroupOrderWithItems,
    paymentType: 'cash' | 'bank_transfer',
    alreadyPaid = false,
  ) {
    // Bảng giá chốt từ cùng engine hiển thị cho khách; đơn nhóm không dùng điểm UjCha.
    const promoSnapshot = await this.promoConfig.getLivePromoConfig();
    const pricing = await this.computePricing(go, promoSnapshot);
    const rewardItemId = pricing.hostReward.itemId;

    let totalAmount = new Prisma.Decimal(0);

    const orderItemsData: Prisma.OrderItemCreateManyOrderInput[] = [];

    for (const participant of go.participants) {
      for (const item of participant.items) {
        const toppings = Array.isArray(item.toppingsJson)
          ? item.toppingsJson
          : [];
        const toppingSum = participantItemsSubtotal([
          { unitPrice: 0, quantity: 1, toppingsJson: toppings },
        ]);
        const unitPrice = new Prisma.Decimal(item.unitPrice).add(
          new Prisma.Decimal(toppingSum),
        );
        const lineTotal = unitPrice.mul(item.quantity);
        totalAmount = totalAmount.add(lineTotal);

        orderItemsData.push({
          productId: item.productId,
          quantity: item.quantity,
          price: unitPrice,
          extrasJson: item.toppingsJson ?? [],
          optionsJson: item.selectedOptions ?? {},
          optionDetailsJson: [],
          note:
            item.id === rewardItemId
              ? [HOST_REWARD_NOTE, item.note].filter(Boolean).join(' ')
              : (item.note ?? null),
        });
      }
    }

    // Order.discountAmount gồm cả ly thưởng để tổng đơn khớp; phần giảm nhóm lưu riêng.
    const discountAmount = new Prisma.Decimal(
      pricing.groupDiscount +
      pricing.hostRewardDiscount +
      pricing.freeUpgradeDiscount,
    );

    // ── Resolve toạ độ giao hàng: ưu tiên addressId đã lưu, fallback inline ──
    let resolvedLat: number | null = null;
    let resolvedLng: number | null = null;
    let resolvedFullAddress: string | null = null;

    if (go.addressId) {
      const addr = await this.prisma.address.findUnique({
        where: { id: go.addressId },
        select: { fullAddress: true, lat: true, lng: true },
      });
      if (addr) {
        resolvedFullAddress = addr.fullAddress;
        resolvedLat = addr.lat;
        resolvedLng = addr.lng;
      }
    } else if (go.inlineFullAddress) {
      resolvedFullAddress = go.inlineFullAddress;
      resolvedLat = go.inlineLat ?? null;
      resolvedLng = go.inlineLng ?? null;
    }

    const shippingFee = new Prisma.Decimal(go.shippingFee ?? 0);
    const isSplitBankTransfer =
      !alreadyPaid &&
      paymentType === 'bank_transfer' &&
      go.paymentMode === 'split';

    const finalAmount = totalAmount.sub(discountAmount).add(shippingFee);
    const paymentCode = await this.generateOrderPaymentCode();
    const host = await this.prisma.user.findUnique({
      where: { id: go.hostUserId },
      select: { name: true, phone: true },
    });

    const order = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.order.create({
          data: {
            userId: go.hostUserId,
            type: go.type,
            addressId: go.addressId ?? null,
            tableId: go.tableId ?? null,
            pickupTime: go.pickupTime ?? null,
            scheduledDeliveryTime: go.scheduledDeliveryTime ?? null,
            totalAmount,
            discountAmount,
            finalAmount,
            shippingFee,
            status: OrderStatus.pending,
            paymentStatus: alreadyPaid
              ? PaymentStatus.paid
              : PaymentStatus.pending,
            paidAt: alreadyPaid ? new Date() : null,
            paymentType,
            paymentCode,
            guestDeliveryName: host?.name ?? null,
            guestDeliveryPhone: host?.phone ?? null,
            guestDeliveryAddress: !go.addressId
              ? (go.inlineFullAddress ?? null)
              : null,
            guestDeliveryLat: !go.addressId ? (go.inlineLat ?? null) : null,
            guestDeliveryLng: !go.addressId ? (go.inlineLng ?? null) : null,
            items: { createMany: { data: orderItemsData } },
          },
          include: {
            items: { include: { product: { select: { name: true } } } },
          },
        });

        await tx.groupOrder.update({
          where: { id: go.id },
          data: {
            promoConfigSnapshot:
              promoSnapshot as unknown as Prisma.InputJsonValue,
            pricingSnapshot: pricing as unknown as Prisma.InputJsonValue,
            groupDiscountAmount: new Prisma.Decimal(pricing.groupDiscount),
          },
        });
        if (pricing.hostReward.applied) {
          const ledger = {
            sourceOrderId: created.id,
            redeemedOrderId: created.id,
            redeemedProductId: pricing.hostReward.productId,
            redeemedAt: new Date(),
            status: 'redeemed' as const,
            maxRetailPrice: new Prisma.Decimal(
              pricing.hostReward.maxRetailPrice,
            ),
            eligibleProductIds: promoSnapshot.hostReward.eligibleProductIds,
            eligibleCategoryIds: promoSnapshot.hostReward.eligibleCategoryIds,
            revokedAt: null,
            revokeReason: null,
          };
          await tx.groupHostReward.upsert({
            where: { groupOrderId: go.id },
            create: {
              ...ledger,
              groupOrderId: go.id,
              userId: go.hostUserId,
              code: `FREE-${randomBytes(4).toString('hex').toUpperCase()}`,
            },
            update: ledger,
          });
        }
        for (const row of pricing.participants) {
          await tx.groupOrderParticipant.update({
            where: { id: row.participantId },
            data: {
              itemsSubtotal: new Prisma.Decimal(row.itemsSubtotal),
              groupDiscountShare: new Prisma.Decimal(row.groupDiscountShare),
              shippingShare: new Prisma.Decimal(row.shippingShare),
              contributionAmount: new Prisma.Decimal(row.contribution),
              // Split + chuyển khoản: số tiền webhook cần nhận từ từng người.
              ...(isSplitBankTransfer && row.itemsSubtotal > 0
                ? { amountDue: new Prisma.Decimal(row.contribution) }
                : {}),
            },
          });
        }
        return created;
      },
      { timeout: 15000, maxWait: 10000 },
    );

    this.ordersGateway.emitOrderCreated({
      orderId: order.id,
      type: order.type,
    });

    this.mailService
      .sendNewOrderNotification({
        orderId: order.id,
        paymentCode: order.paymentCode,
        type: order.type,
        customerName: order.guestDeliveryName ?? 'Khách',
        customerPhone: order?.guestDeliveryPhone ?? 'N/A',
        address: resolvedFullAddress,
        coordinate:
          resolvedLat != null && resolvedLng != null
            ? { lat: resolvedLat, lng: resolvedLng }
            : null,
        totalAmount: order.finalAmount,
        items: order.items.map((x) => ({
          name: x.product?.name,
          quantity: x.quantity,
          price: x.price,
        })),
      })
      .catch(() => { });

    void this.notifyGroupOrderCreated(
      go.participants,
      order.id,
      paymentCode,
    ).catch((err: unknown) =>
      this.logger.error(`Group order notification failed: ${err}`),
    );

    return {
      ...order,
      groupDiscount: pricing.groupDiscount,
      hostRewardDiscount: pricing.hostRewardDiscount,
      freeUpgradeDiscount: pricing.freeUpgradeDiscount,
      appliedTier: pricing.appliedTier,
    };
  }

  private async notifyGroupOrderCreated(
    participants: Array<{ userId: string | null; items: unknown[] }>,
    orderId: string,
    paymentCode: string,
  ) {
    const userIds = participants
      .filter((p) => p.userId != null && p.items.length > 0)
      .map((p) => p.userId!);

    await Promise.allSettled(
      userIds.map((userId) =>
        this.notificationService.createAndEmit({
          userId,
          type: 'order',
          title: 'Đơn nhóm đã được đặt',
          content: `Đơn nhóm đã được đặt thành công! Mã đơn: #${paymentCode}`,
          data: { orderId, paymentCode, notifKey: 'group_order_placed' },
        }),
      ),
    );
  }

  async checkoutSplitCash(token: string, sessionToken: string) {
    const { go, participant } = await this.resolveParticipant(
      token,
      sessionToken,
    );

    if (!participant.isHost)
      throw new ForbiddenException('Chi chu nhom moi co the dat don.');
    if (
      go.status !== GroupOrderStatus.collecting &&
      go.status !== GroupOrderStatus.locked
    ) {
      throw new BadRequestException('Don nhom khong o trang thai hop le.');
    }
    if ((go as any).paymentMode !== 'split')
      throw new BadRequestException('Chi ap dung cho don nhom chia tien.');
    if (
      (go as any).paymentType !== null &&
      (go as any).paymentType !== 'cash'
    ) {
      throw new BadRequestException('Chi ap dung cho phuong thuc tien mat.');
    }
    await this.storeStatus.assertOpenForOrders();
    const goFull = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: { include: { items: true } } },
    });

    const withItems = goFull!.participants.filter(
      (p: any) => p.items.length > 0,
    );
    if (withItems.length === 0)
      throw new BadRequestException('Chua co mon nao duoc chon.');

    // Lock (if still collecting) + mark all participants as cash/paid atomically
    const lockOp =
      go.status === GroupOrderStatus.collecting
        ? [
          this.prisma.groupOrder.update({
            where: { token },
            data: { status: GroupOrderStatus.locked },
          }),
        ]
        : [];

    await this.prisma.$transaction([
      ...lockOp,
      ...withItems.map((p: any) =>
        this.prisma.groupOrderParticipant.update({
          where: { id: p.id },
          data: {
            paymentType: 'cash' as any,
            paymentStatus: 'paid' as any,
            paidAt: new Date(),
          },
        }),
      ),
    ]);

    // Re-fetch with updated payment fields for createFinalOrder
    const goForOrder = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: { include: { items: true } } },
    });

    // Cash delivery: shipper collects on arrival → paymentStatus = pending on the Order
    const order = await this.createFinalOrder(goForOrder!, 'cash', false);
    if (goForOrder?.id) {
      await this.chatService.closeRoomForGroupOrder(goForOrder?.id);
    }
    await this.prisma.groupOrder.update({
      where: { token },
      data: { status: GroupOrderStatus.completed, orderId: order.id },
    });

    const updated = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    return { groupOrder: await this.serialize(updated!), order };
  }

  private async generateOrderPaymentCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = `UJCHA-${randomBytes(4).toString('hex').toUpperCase()}`;
      const clash = await this.prisma.order.findUnique({
        where: { paymentCode: code },
      });
      if (!clash) return code;
    }
    throw new InternalServerErrorException(
      'Could not generate unique payment code.',
    );
  }

  async fetchSerializedState(token: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: this.fullInclude(),
    });
    if (!go) return null;
    return await this.serialize(go);
  }

  async resolveParticipant(token: string, sessionToken: string) {
    const go = await this.prisma.groupOrder.findUnique({
      where: { token },
      include: { participants: true },
    });
    if (!go) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn nhóm.',
        code: 'GROUP_ORDER_NOT_FOUND',
      });
    }

    const participant = go.participants.find(
      (p) => p.sessionToken === sessionToken,
    );
    if (!participant) {
      throw new ForbiddenException({
        message: 'Phiên làm việc không hợp lệ.',
        code: 'GROUP_ORDER_SESSION_INVALID',
      });
    }

    return { go, participant };
  }

  async cancelGroupOrdersAndReleasePoints(
    groupIds: string[],
    orderIds: string[],
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.order.updateMany({
          where: { id: { in: orderIds } },
          data: { status: OrderStatus.cancelled },
        });
        await tx.groupOrder.updateMany({
          where: { id: { in: groupIds } },
          data: { status: GroupOrderStatus.cancelled },
        });
        for (const orderId of orderIds) {
          await this.orderService.restorePointsForOrder(tx, orderId);
        }
      },
      { timeout: 30000, maxWait: 10000 },
    );
    await Promise.allSettled(
      groupIds.map((id) => this.chatService.closeRoomForGroupOrder(id)),
    );
  }

  private async allocParticipantQrToken(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const token = `UJCHA-${randomBytes(4).toString('hex').toUpperCase()}`;
      const [p, o] = await Promise.all([
        this.prisma.groupOrderParticipant.findFirst({
          where: { paymentQrToken: token },
          select: { id: true },
        }),
        this.prisma.order.findUnique({
          where: { paymentCode: token },
          select: { id: true },
        }),
      ]);
      if (!p && !o) return token;
    }
    throw new InternalServerErrorException(
      'Could not generate unique payment QR token.',
    );
  }
}
