import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderStatus,
  OrderType,
  PaymentStatus,
  PointSource,
  PointTransactionType,
  Prisma,
} from '@prisma/client';
import { PointOrderRewardService } from '../../point/point-order-reward.service';
import { PointService } from '../../point/point.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ReferralRewardProcessingService } from '../../referral/referral-reward-processing.service';
import { OrderService } from '../../order/order.service';
import { OrdersGateway } from '../../events/orders.gateway';
import { NotificationService } from '../../notification/notification.service';
import { GroupOrderGateway } from '../../group-order/group-order.gateway';
import { GroupOrderService } from '../../group-order/group-order.service';
import type { UpdateOrderStatusDto } from '../../order/dto/update-order-status.dto';
import type { AdminCreateOrderDto } from './dto/admin-create-order.dto';
import type { AdminOrderMetricsQueryDto } from './dto/admin-order-metrics-query.dto';
import type { AssignShipperDto } from './dto/assign-shipper.dto';
import type { AdminOrderListQueryDto } from './dto/admin-order-list-query.dto';
import type { BulkUpdateOrderStatusDto } from './dto/bulk-update-order-status.dto';
import { withGuestAddressFallback } from '../../../helper/utils';
import { PushService } from '../../push/push.service';
import { InventoryService } from '../inventory/inventory.service';
import { ChatService } from '../../chat/chat.service';

const VN_TZ = '+07:00';
function vnStartOfDay(d: string): Date {
  return new Date(`${d}T00:00:00${VN_TZ}`);
}
function vnEndOfDay(d: string): Date {
  return new Date(`${d}T23:59:59.999${VN_TZ}`);
}
function vnTodayStr(): string {
  const vnNow = new Date(Date.now() + 7 * 3600_000);
  const y = vnNow.getUTCFullYear();
  const m = String(vnNow.getUTCMonth() + 1).padStart(2, '0');
  const day = String(vnNow.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    s,
  );
}

const adminOrderInclude = {
  user: {
    select: { id: true, name: true, phone: true, email: true, avatar: true },
  },
  address: true,
  table: true,
  shipper: true,
  items: {
    orderBy: { id: 'asc' as const },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          imageUrls: true,
          price: true,
        },
      },
    },
  },
  groupOrder: {
    select: {
      id: true,
      token: true,
      paymentMode: true,
      shippingFeeMode: true,
      participants: {
        orderBy: { joinedAt: 'asc' as const },
        select: {
          id: true,
          userId: true,
          guestName: true,
          isHost: true,
          paymentStatus: true,
          pointsToUse: true,
          pointDiscountAmount: true,
          user: { select: { id: true, name: true } },
          items: {
            select: {
              id: true,
              productId: true,
              quantity: true,
              unitPrice: true,
              selectedOptions: true,
              toppingsJson: true,
              note: true,
              product: { select: { id: true, name: true, imageUrls: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderInclude;

export type AdminOrderPayload = Prisma.OrderGetPayload<{
  include: typeof adminOrderInclude;
}>;

const STATUS_NOTIF: Partial<
  Record<
    OrderStatus,
    (code: string) => { title: string; content: string; notifKey: string }
  >
> = {
  [OrderStatus.confirmed]: (code) => ({
    title: 'Đơn hàng đã được xác nhận',
    content: `Đơn #${code} đã xác nhận và đang được chuẩn bị.`,
    notifKey: 'order_confirmed',
  }),
  [OrderStatus.preparing]: (code) => ({
    title: 'Đơn đang được pha chế',
    content: `Đơn #${code} đang được pha chế, vui lòng chờ một chút!`,
    notifKey: 'order_preparing',
  }),
  [OrderStatus.ready]: (code) => ({
    title: 'Đơn hàng đã sẵn sàng',
    content: `Đơn #${code} đã sẵn sàng. Đến lấy hoặc chờ giao nhé!`,
    notifKey: 'order_ready',
  }),
  [OrderStatus.delivering]: (code) => ({
    title: 'Đơn đang trên đường giao',
    content: `Đơn #${code} đang trên đường đến bạn.`,
    notifKey: 'order_delivering',
  }),
  [OrderStatus.arrived]: (code) => ({
    title: 'Shipper đã đến nơi',
    content: `Đơn #${code} đã đến địa chỉ giao hàng.`,
    notifKey: 'order_arrived',
  }),
  [OrderStatus.cancelled]: (code) => ({
    title: 'Đơn hàng đã bị hủy',
    content: `Đơn #${code} đã bị hủy.`,
    notifKey: 'order_cancelled',
  }),
};

@Injectable()
export class AdminOrderService {
  private readonly logger = new Logger(AdminOrderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderService: OrderService,
    private readonly pointOrderReward: PointOrderRewardService,
    private readonly pointService: PointService,
    private readonly referralRewardProcessing: ReferralRewardProcessingService,
    private readonly ordersGateway: OrdersGateway,
    private readonly notificationService: NotificationService,
    private readonly groupOrderGateway: GroupOrderGateway,
    private readonly groupOrderService: GroupOrderService,
    private readonly pushService: PushService,
    private readonly inventoryService: InventoryService,
    private readonly chatService: ChatService,
  ) { }

  async findAll(query: AdminOrderListQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const and = this.buildCommonWhere(query);

    if (query.from || query.to) {
      and.push({
        createdAt: {
          ...(query.from ? { gte: vnStartOfDay(query.from) } : {}),
          ...(query.to ? { lte: vnEndOfDay(query.to) } : {}),
        },
      });
    }

    if (query.unassignedShipper === true) {
      and.push({ type: OrderType.delivery });
      and.push({ shipperId: null });
      and.push({
        status: { notIn: [OrderStatus.cancelled, OrderStatus.completed] },
      });
    }

    if (query.isExternal === true) {
      and.push({ guestDeliveryName: { startsWith: '[' } });
    }

    const where: Prisma.OrderWhereInput = and.length > 0 ? { AND: and } : {};

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: adminOrderInclude,
      }),
    ]);

    return {
      items: rows.map((o) => this.withTypeDisplay(o)),
      total,
      page,
      pageSize,
    };
  }

  async getStats(query: AdminOrderMetricsQueryDto) {
    const today = vnTodayStr();
    const start = query.from ? vnStartOfDay(query.from) : vnStartOfDay(today);
    const end = query.to ? vnEndOfDay(query.to) : vnEndOfDay(today);

    const commonAnd = this.buildCommonWhere(query);
    commonAnd.push({ createdAt: { gte: start, lte: end } });

    const [paidAgg, activeCount, completedCount, cancelledCount] =
      await this.prisma.$transaction([
        this.prisma.order.aggregate({
          where: {
            AND: [...commonAnd, { paymentStatus: PaymentStatus.paid }],
          },
          _sum: { finalAmount: true },
          _count: true,
        }),
        this.prisma.order.count({
          where: {
            AND: [
              ...commonAnd,
              {
                status: {
                  in: [
                    OrderStatus.pending,
                    OrderStatus.confirmed,
                    OrderStatus.preparing,
                    OrderStatus.ready,
                    OrderStatus.delivering,
                  ],
                },
              },
            ],
          },
        }),
        this.prisma.order.count({
          where: { AND: [...commonAnd, { status: OrderStatus.completed }] },
        }),
        this.prisma.order.count({
          where: { AND: [...commonAnd, { status: OrderStatus.cancelled }] },
        }),
      ]);

    const revenue = Number(paidAgg._sum.finalAmount ?? 0);
    const paidN = paidAgg._count;
    const avgOrderValue = paidN > 0 ? revenue / paidN : 0;
    const denom = completedCount + cancelledCount;
    const fulfillmentSuccessPercent =
      denom > 0 ? Math.round((completedCount / denom) * 1000) / 10 : 100;

    return {
      totalRevenue: revenue,
      activeOrders: activeCount,
      avgOrderValue,
      fulfillmentSuccessPercent,
      range: { from: start.toISOString(), to: end.toISOString() },
    };
  }

  /** Member tuỳ chọn; không tạo user ảo trong DB. */
  private async resolveOrderUserId(
    dto: AdminCreateOrderDto,
  ): Promise<string | null> {
    const raw = dto.userId?.trim();
    if (!raw) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: raw },
      select: { id: true },
    });
    if (!user) {
      throw new BadRequestException({
        message: 'Không tìm thấy khách.',
        code: 'ORDER_USER_NOT_FOUND',
      });
    }
    return raw;
  }

  async createAsAdmin(
    dto: AdminCreateOrderDto,
    opts?: { skipOptionValidation?: boolean },
  ) {
    const userId = await this.resolveOrderUserId(dto);
    const { userId: _omit, paymentStatus: initialPaymentStatus, ...rest } = dto;
    const created = await this.orderService.createOrder(userId, rest, {
      skipPickupLead: true,
      skipStoreHoursCheck: true,
      initialPaymentStatus,
      skipOptionValidation: opts?.skipOptionValidation,
    });

    const result = await this.findById(created.id);
    return result;
  }

  async remove(orderId: string) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn.',
        code: 'ORDER_NOT_FOUND',
      });
    }
    await this.prisma.$transaction(
      async (tx) => {
        await this.orderService.restorePointsForOrder(tx, orderId);
        await tx.payment.deleteMany({ where: { orderId } });
        await tx.order.delete({ where: { id: orderId } });
      },
      {
        timeout: 15000,
        maxWait: 10000,
      },
    );
  }

  async findById(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: adminOrderInclude,
    });
    if (!order) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn.',
        code: 'ORDER_NOT_FOUND',
      });
    }
    return this.withTypeDisplay(order);
  }

  async updateStatus(orderId: string, dto: UpdateOrderStatusDto) {
    if (dto.status === undefined && dto.paymentStatus === undefined) {
      throw new BadRequestException({
        message: 'Cần ít nhất status hoặc paymentStatus.',
        code: 'ORDER_STATUS_UPDATE_EMPTY',
      });
    }

    const existing = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!existing) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn.',
        code: 'ORDER_NOT_FOUND',
      });
    }

    const shouldRewardPoints =
      dto.status === OrderStatus.completed &&
      existing.status !== OrderStatus.completed;

    const shouldSpendPoints =
      dto.paymentStatus === PaymentStatus.paid &&
      existing.paymentStatus !== PaymentStatus.paid &&
      existing.pointsReserved > 0;

    const isCancelling =
      dto.status === OrderStatus.cancelled &&
      existing.status !== OrderStatus.cancelled;

    if (shouldSpendPoints) {
      if (!existing.userId) {
        throw new BadRequestException({
          message:
            'Đơn không gắn tài khoản không thể trừ điểm đã giữ (pointsReserved).',
          code: 'ORDER_POINTS_REQUIRE_USER',
        });
      }
      const updated = await this.prisma.$transaction(
        async (tx) => {
          await this.pointService.spendReservedPointsTx(
            tx,
            existing.userId!,
            existing.pointsReserved,
            {
              source: PointSource.order,
              referenceId: orderId,
            },
          );

          const spendTs: Prisma.OrderUpdateInput = {};
          if (dto.status === OrderStatus.confirmed)
            spendTs.confirmedAt = new Date();
          if (dto.status === OrderStatus.preparing)
            spendTs.preparingAt = new Date();
          if (dto.status === OrderStatus.ready) spendTs.readyAt = new Date();
          if (dto.status === OrderStatus.completed)
            spendTs.completedAt = new Date();
          if (dto.status === OrderStatus.cancelled)
            spendTs.cancelledAt = new Date();

          const result = await tx.order.update({
            where: { id: orderId },
            data: {
              ...(dto.status !== undefined && { status: dto.status }),
              ...(dto.paymentStatus !== undefined && {
                paymentStatus: dto.paymentStatus,
              }),
              pointsConsumed: existing.pointsReserved,
              pointsReserved: 0,
              ...spendTs,
            },
            include: adminOrderInclude,
          });

          if (dto.status === OrderStatus.completed) {
            await this.orderService.spendGroupParticipantReservedPoints(
              tx,
              orderId,
            );
          }

          if (isCancelling) {
            await this.orderService.restorePointsForOrder(tx, orderId);
          }

          return result;
        },
        {
          timeout: 15000,
          maxWait: 10000,
        },
      );

      if (shouldRewardPoints) {
        this.fireOrderCompletionSideEffects(
          updated.id,
          existing.userId,
          updated.paymentCode,
        );
      } else if (dto.status !== undefined) {
        const nFn = STATUS_NOTIF[dto.status];
        if (nFn) {
          const { title, content, notifKey } = nFn(updated.paymentCode);
          void this.resolveOrderUserIds(updated.id, existing.userId)
            .then((userIds) =>
              this.notificationService.upsertOrderNotificationForMany(userIds, {
                type: 'order',
                title,
                content,
                data: {
                  orderId: updated.id,
                  paymentCode: updated.paymentCode,
                  notifKey,
                },
              }),
            )
            .catch(() => null);
        }
      }

      if (dto.status !== undefined) {
        this.ordersGateway.emitOrderStatusUpdated({
          orderId,
          status: dto.status,
        });
        void this.pushService
          .notifyOrderStatusToParticipants(
            orderId,
            dto.status,
            updated.paymentCode,
          )
          .catch((err: unknown) => this.logger.error(err));
      }
      if (
        dto.status === OrderStatus.completed ||
        dto.status === OrderStatus.cancelled
      ) {
        void this.chatService
          .closeRoomForOrder(orderId)
          .catch((err: unknown) => this.logger.error(err));
      }
      return this.withTypeDisplay(updated);
    }

    // ── Nhánh 2: mọi trường hợp khác (đổi status thường, hoặc hủy đơn còn pending) ──
    const statusTs: Prisma.OrderUpdateInput = {};
    if (dto.status === OrderStatus.confirmed) statusTs.confirmedAt = new Date();
    if (dto.status === OrderStatus.preparing) statusTs.preparingAt = new Date();
    if (dto.status === OrderStatus.ready) statusTs.readyAt = new Date();
    if (dto.status === OrderStatus.delivering)
      statusTs.deliveringAt = new Date();
    if (dto.status === OrderStatus.completed) statusTs.completedAt = new Date();
    if (dto.status === OrderStatus.cancelled) statusTs.cancelledAt = new Date();

    const dataUpdate: Prisma.OrderUpdateInput = {
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.paymentStatus !== undefined && {
        paymentStatus: dto.paymentStatus,
      }),
      ...statusTs,
    };

    if (dto.paymentStatus) {
      dataUpdate.paymentStatus = dto.paymentStatus;
      if (dto.paymentStatus === PaymentStatus.paid) {
        dataUpdate.paidAt = new Date();
      }
    }

    const updated = await this.prisma.$transaction(
      async (tx) => {
        // Hoàn thành mà không kèm "đã thanh toán" (vd. đơn tiền mặt giao xong): điểm khách giữ
        // cho đơn vẫn phải bị trừ — trước đây nhánh này bỏ qua nên khách còn nguyên điểm mà
        // vẫn được tích điểm. Hủy đơn thì restorePointsForOrder lo phần nhả/hoàn điểm.
        if (dto.status === OrderStatus.completed) {
          await this.pointService.settleOrderReservedPointsTx(tx, orderId);
        }
        const result = await tx.order.update({
          where: { id: orderId },
          data: dataUpdate,
          include: adminOrderInclude,
        });

        if (dto.status === OrderStatus.completed) {
          await this.orderService.spendGroupParticipantReservedPoints(
            tx,
            orderId,
          );
        }

        if (isCancelling) {
          await this.orderService.restorePointsForOrder(tx, orderId);
        }

        return result;
      },
      {
        timeout: 15000,
        maxWait: 10000,
      },
    );

    if (shouldRewardPoints) {
      this.fireOrderCompletionSideEffects(
        updated.id,
        existing.userId,
        updated.paymentCode,
      );
    } else if (dto.status !== undefined) {
      const nFn = STATUS_NOTIF[dto.status];
      if (nFn) {
        const { title, content, notifKey } = nFn(updated.paymentCode);
        void this.resolveOrderUserIds(updated.id, existing.userId)
          .then((userIds) =>
            this.notificationService.upsertOrderNotificationForMany(userIds, {
              type: 'order',
              title,
              content,
              data: {
                orderId: updated.id,
                paymentCode: updated.paymentCode,
                notifKey,
              },
            }),
          )
          .catch(() => null);
      }
    }

    if (dto.status !== undefined) {
      this.ordersGateway.emitOrderStatusUpdated({
        orderId,
        status: dto.status,
      });

      if (
        dto.status === OrderStatus.confirmed &&
        existing.type === OrderType.delivery &&
        !existing.shipperId
      ) {
        this.ordersGateway.emitNewDeliveryOrder({
          orderId: updated.id,
          paymentCode: updated.paymentCode,
          customerName:
            updated.user?.name ?? (updated as any).guestDeliveryName ?? 'Khách',
          customerPhone:
            updated.user?.phone ?? (updated as any).guestDeliveryPhone ?? '',
          address: updated.address?.fullAddress ?? '',
          addressNote: updated.address?.note ?? null,
          lat: updated.address ? ((updated.address as any).lat ?? null) : null,
          lng: updated.address ? ((updated.address as any).lng ?? null) : null,
          items: updated.items.map((i) => ({
            name: i.product?.name ?? '',
            quantity: i.quantity,
            price: Number(i.price),
            imageUrl: i.product?.imageUrls?.[0] ?? null,
            optionsJson: (i.optionsJson ?? {}) as Record<string, string>,
            extrasJson: (i.extrasJson ?? []) as Array<{
              name: string;
              price: number;
            }>,
            note: i.note ?? null,
          })),
          totalAmount: Number(updated.finalAmount),
          shippingFee: Number(updated.shippingFee),
          paymentType: updated.paymentType,
        });
      }

      if (updated.shipperId) {
        this.ordersGateway.emitShipperOrderStatusUpdated({
          orderId,
          status: dto.status,
          shipperId: updated.shipperId,
        });
      } else if (
        updated.type === OrderType.delivery &&
        dto.status !== undefined
      ) {
        this.ordersGateway.emitAvailableOrderStatus({
          orderId,
          status: dto.status,
        });
      }
    }
    if (
      dto.status === OrderStatus.completed ||
      dto.status === OrderStatus.cancelled
    ) {
      void this.chatService
        .closeRoomForOrder(orderId)
        .catch((err: unknown) => this.logger.error(err));
    }
    return this.withTypeDisplay(updated);
  }

  private async resolveOrderUserIds(
    orderId: string,
    ownerUserId: string | null,
  ): Promise<string[]> {
    const participants = await this.prisma.groupOrderParticipant.findMany({
      where: { groupOrder: { orderId }, userId: { not: null } },
      select: { userId: true },
    });
    const ids = new Set<string>();
    if (ownerUserId) ids.add(ownerUserId);
    for (const p of participants) if (p.userId) ids.add(p.userId);
    return [...ids];
  }

  private fireOrderCompletionSideEffects(
    orderId: string,
    userId?: string | null,
    paymentCode?: string,
  ) {
    void this.referralRewardProcessing
      .tryProcessReferralOnOrderCompleted(orderId)
      .catch((err: unknown) => {
        this.logger.error(err);
      });
    void this.rewardAndNotifyCompletion(
      orderId,
      userId ?? null,
      paymentCode ?? '',
    ).catch((err: unknown) => {
      this.logger.error(err);
    });
    void this.inventoryService
      .deductForOrder(orderId)
      .catch((err: unknown) => this.logger.error(err));
  }

  private async rewardAndNotifyCompletion(
    orderId: string,
    ownerId: string | null,
    paymentCode: string,
  ) {
    try {
      await this.pointOrderReward.tryRewardOrderCompletion(orderId);
    } catch (err) {
      this.logger.error(err);
    }
    const allUserIds = await this.resolveOrderUserIds(orderId, ownerId);
    if (allUserIds.length === 0) return;

    const points = ownerId
      ? await this.prisma.pointTransaction
        .findFirst({
          where: {
            userId: ownerId,
            source: PointSource.order,
            referenceId: orderId,
            type: PointTransactionType.earn,
          },
          select: { amount: true },
        })
        .then((t) => t?.amount ?? 0)
        .catch(() => 0)
      : 0;

    await Promise.allSettled(
      allUserIds.map((userId) =>
        this.notificationService.upsertOrderNotification({
          userId,
          type: 'order',
          title: 'Đơn hàng hoàn thành',
          content:
            userId === ownerId && points > 0
              ? `Đơn #${paymentCode} hoàn thành. Bạn tích được ${points} điểm!`
              : `Đơn #${paymentCode} hoàn thành. Cảm ơn bạn đã sử dụng UjCha!`,
          data: {
            orderId,
            paymentCode,
            earnedPoints: userId === ownerId ? points : 0,
            notifKey: 'order_completed',
          },
        }),
      ),
    );
  }

  private buildCommonWhere(query: {
    type?: OrderType;
    status?: OrderStatus;
    q?: string;
    isGroupOrder?: boolean;
  }): Prisma.OrderWhereInput[] {
    const and: Prisma.OrderWhereInput[] = [];
    const qx = query.q?.trim();

    if (query.type !== undefined) and.push({ type: query.type });
    if (query.status !== undefined) and.push({ status: query.status });

    if (qx) {
      and.push({
        OR: [
          { paymentCode: { contains: qx, mode: 'insensitive' } },
          { guestDeliveryAddress: { contains: qx, mode: 'insensitive' } },
          { guestDeliveryPhone: { contains: qx, mode: 'insensitive' } },
          { guestDeliveryName: { contains: qx, mode: 'insensitive' } },
          { user: { name: { contains: qx, mode: 'insensitive' } } },
          { user: { phone: { contains: qx, mode: 'insensitive' } } },
          { user: { email: { contains: qx, mode: 'insensitive' } } },
          ...(isUuid(qx) ? [{ id: qx }] : []),
        ],
      });
    }

    if (query.isGroupOrder === true) and.push({ groupOrder: { isNot: null } });
    if (query.isGroupOrder === false) and.push({ groupOrder: { is: null } });

    return and;
  }

  async bulkUpdateStatus(dto: BulkUpdateOrderStatusDto) {
    const bulkTs: Record<string, Date> = {};
    if (dto.status === OrderStatus.confirmed) bulkTs.confirmedAt = new Date();
    if (dto.status === OrderStatus.preparing) bulkTs.preparingAt = new Date();
    if (dto.status === OrderStatus.ready) bulkTs.readyAt = new Date();
    if (dto.status === OrderStatus.delivering) bulkTs.deliveringAt = new Date();
    if (dto.status === OrderStatus.completed) bulkTs.completedAt = new Date();
    if (dto.status === OrderStatus.cancelled) bulkTs.cancelledAt = new Date();

    if (dto.status === OrderStatus.cancelled) {
      await this.prisma.$transaction(
        async (tx) => {
          for (const id of dto.orderIds) {
            await this.orderService.restorePointsForOrder(tx, id);
          }
        },
        { timeout: 20000, maxWait: 10000 },
      );
    }

    if (dto.status === OrderStatus.completed) {
      const pending = await this.prisma.order.findMany({
        where: { id: { in: dto.orderIds }, pointsReserved: { gt: 0 } },
        select: { id: true, userId: true, pointsReserved: true },
      });

      await this.prisma.$transaction(
        async (tx) => {
          for (const o of pending) {
            if (!o.userId) continue; // đơn guest không thể có pointsReserved > 0 (do resolveOrderUserId), nhưng phòng hờ
            await this.pointService.spendReservedPointsTx(
              tx,
              o.userId,
              o.pointsReserved,
              { source: PointSource.order, referenceId: o.id },
            );
            await tx.order.update({
              where: { id: o.id },
              data: { pointsConsumed: o.pointsReserved, pointsReserved: 0 },
            });
          }
        },
        { timeout: 20000, maxWait: 10000 },
      );
    }
    const updated = await this.prisma.order.updateMany({
      where: { id: { in: dto.orderIds } },
      data: { status: dto.status, ...bulkTs },
    });

    for (const id of dto.orderIds) {
      this.ordersGateway.emitOrderStatusUpdated({
        orderId: id,
        status: dto.status,
      });
    }

    const bulkOrders = await this.prisma.order.findMany({
      where: { id: { in: dto.orderIds } },
      select: { id: true, userId: true, paymentCode: true },
    });

    for (const o of bulkOrders) {
      this.ordersGateway.emitOrderStatusUpdated({
        orderId: o.id,
        status: dto.status,
      });
      void this.pushService
        .notifyOrderStatusToParticipants(o.id, dto.status, o.paymentCode)
        .catch((err: unknown) => this.logger.error(err));
      if (
        dto.status === OrderStatus.completed ||
        dto.status === OrderStatus.cancelled
      ) {
        void this.chatService
          .closeRoomForOrder(o.id)
          .catch((err: unknown) => this.logger.error(err));
      }
      if (dto.status === OrderStatus.completed) {
        this.fireOrderCompletionSideEffects(o.id, o.userId, o.paymentCode);
      } else {
        const nFn = STATUS_NOTIF[dto.status];
        if (nFn) {
          const { title, content, notifKey } = nFn(o.paymentCode);
          void this.resolveOrderUserIds(o.id, o.userId)
            .then((userIds) =>
              this.notificationService.upsertOrderNotificationForMany(userIds, {
                type: 'order',
                title,
                content,
                data: { orderId: o.id, paymentCode: o.paymentCode, notifKey },
              }),
            )
            .catch(() => null);
        }
      }
    }

    return { updated: updated.count };
  }

  async assignShipper(orderId: string, dto: AssignShipperDto) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn.',
        code: 'ORDER_NOT_FOUND',
      });
    }
    if (order.type !== OrderType.delivery) {
      throw new BadRequestException({
        message: 'Chỉ đơn giao hàng (delivery) mới gán shipper.',
        code: 'ORDER_ASSIGN_SHIPPER_NOT_DELIVERY',
      });
    }

    const shipper = await this.prisma.shipper.findFirst({
      where: { id: dto.shipperId, isActive: true },
    });
    if (!shipper) {
      throw new BadRequestException({
        message: 'Shipper không tồn tại hoặc đang tắt.',
        code: 'SHIPPER_INVALID',
      });
    }

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { shipperId: dto.shipperId },
      include: adminOrderInclude,
    });
    this.ordersGateway.emitShipperAssigned({
      orderId,
      shipperId: dto.shipperId,
    });
    return this.withTypeDisplay(updated);
  }

  async checkReturning(phones: string[], userIds: string[]) {
    const [byPhone, byUser] = await Promise.all([
      phones.length
        ? this.prisma.order.findMany({
          where: {
            guestDeliveryPhone: { in: phones },
            status: OrderStatus.completed,
          },
          select: { guestDeliveryPhone: true },
          distinct: ['guestDeliveryPhone'],
        })
        : [],
      userIds.length
        ? this.prisma.order.findMany({
          where: { userId: { in: userIds }, status: OrderStatus.completed },
          select: { userId: true },
          distinct: ['userId'],
        })
        : [],
    ]);
    return {
      returningPhones: byPhone.map((o) => o.guestDeliveryPhone!),
      returningUserIds: byUser.map((o) => o.userId!),
    };
  }

  async markParticipantPaid(orderId: string, participantId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        groupOrder: {
          include: {
            participants: { include: { items: true } },
          },
        },
      },
    });
    if (!order?.groupOrder)
      throw new NotFoundException('Không tìm thấy đơn nhóm.');

    const participant = order.groupOrder.participants.find(
      (p) => p.id === participantId,
    );
    if (!participant) throw new NotFoundException('Không tìm thấy thành viên.');

    await this.prisma.groupOrderParticipant.update({
      where: { id: participantId },
      data: { paymentStatus: PaymentStatus.paid, paidAt: new Date() },
    });

    const withItems = order.groupOrder.participants.filter(
      (p) => p.items.length > 0,
    );
    // In split mode: all participants with items must now be paid (including the one just marked)
    const allOthersPaid = withItems
      .filter((p) => p.id !== participantId)
      .every((p) => p.paymentStatus === 'paid');
    // In host_pays mode: only the host's payment settles the order
    const isMarkingHost = participant.isHost;

    const shouldMarkOrderPaid =
      (order.groupOrder.paymentMode === 'split' && allOthersPaid) ||
      (order.groupOrder.paymentMode === 'host_pays' && isMarkingHost);

    if (shouldMarkOrderPaid) {
      await this.prisma.$transaction(
        async (tx) => {
          if (order.userId && order.pointsReserved > 0) {
            await this.pointService.spendReservedPointsTx(
              tx,
              order.userId,
              order.pointsReserved,
              { source: PointSource.order, referenceId: orderId },
            );
          }
          await tx.order.update({
            where: { id: orderId },
            data: {
              paymentStatus: PaymentStatus.paid,
              paidAt: new Date(),
              ...(order.pointsReserved > 0
                ? { pointsConsumed: order.pointsReserved, pointsReserved: 0 }
                : {}),
            },
          });
        },
        { timeout: 15000, maxWait: 10000 },
      );

      this.ordersGateway.emitOrderPaid({
        orderId,
        paymentCode: order.paymentCode,
        transferAmount: Number(order.finalAmount),
        transactionId: `admin-${Date.now()}`,
      });
    }

    const token = order.groupOrder.token;
    const state = await this.groupOrderService.fetchSerializedState(token);
    if (state) {
      this.groupOrderGateway.broadcast(token, state);
    }

    return this.findById(orderId);
  }

  private withTypeDisplay(order: AdminOrderPayload) {
    const orderWithAddress = withGuestAddressFallback(order);

    const typeDisplay =
      orderWithAddress.type === OrderType.delivery
        ? {
          kind: 'delivery' as const,
          delivery: {
            shipperId: orderWithAddress.shipperId,
            shipper: orderWithAddress.shipper,
            address: orderWithAddress.address,
            guestDeliveryAddress: orderWithAddress.guestDeliveryAddress,
            guestDeliveryPhone: orderWithAddress.guestDeliveryPhone,
            guestDeliveryName: orderWithAddress.guestDeliveryName,
          },
        }
        : orderWithAddress.type === OrderType.table
          ? {
            kind: 'table' as const,
            table: {
              tableId: orderWithAddress.tableId,
              table: orderWithAddress.table,
            },
          }
          : {
            kind: 'pickup' as const,
            pickup: { pickupTime: orderWithAddress.pickupTime },
          };

    return { ...orderWithAddress, typeDisplay };
  }
}
