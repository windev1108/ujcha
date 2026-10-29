import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderStatus,
  PaymentStatus,
  PointSource,
  Prisma,
} from '@prisma/client';
import { PointPolicyService } from '../point/point-policy.service';
import { PointService } from '../point/point.service';
import { isGroupPromoOrder } from '../group-promo/group-promo.orders';
import { PrismaService } from '../prisma/prisma.service';

export type OrderPointComputation = {
  baseSubtotalBeforePoints: string;
  maxUsableMoney: string;
  moneyFromPoints: string;
  actualDiscountMoney: string;
  pointsToSpend: number;
  finalAmount: string;
  meetsMinOrderAmount: boolean;
};

@Injectable()
export class OrderPointApplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointPolicy: PointPolicyService,
    private readonly pointService: PointService,
  ) {}

  async getPublicRedemptionConfig() {
    const config = await this.pointPolicy.getActiveConfigRaw();
    if (!config || !config.isActive) return null;
    return {
      pointRate: Number(config.pointRate),
      maxUsagePercent: Number(config.maxUsagePercent),
      minOrderAmountToSpend: Number(config.minOrderAmountToSpend),
    };
  }

  async preview(userId: string, orderId: string, pointToUse: number) {
    const order = await this.loadOrderForPoints(userId, orderId);
    const config = await this.pointPolicy.getActiveConfigRaw();
    if (!config) {
      throw new BadRequestException({
        message: 'Chưa có cấu hình điểm.',
        code: 'POINT_CONFIG_NO_ACTIVE',
      });
    }

    const computed = this.compute(order, config, pointToUse);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { pointBalance: true },
    });
    if (!user) {
      throw new NotFoundException({
        message: 'Không tìm thấy user.',
        code: 'USER_NOT_FOUND',
      });
    }

    return {
      ...computed,
      pointBalance: user.pointBalance,
      sufficientPoints: user.pointBalance >= computed.pointsToSpend,
    };
  }

  async apply(userId: string, orderId: string, pointToUse: number) {
    const order = await this.loadOrderForPoints(userId, orderId);
    const config = await this.pointPolicy.getActiveConfigRaw();
    if (!config) {
      throw new BadRequestException({
        message: 'Chưa có cấu hình điểm.',
        code: 'POINT_CONFIG_NO_ACTIVE',
      });
    }

    const computed = this.compute(order, config, pointToUse);

    if (!computed.meetsMinOrderAmount) {
      throw new BadRequestException({
        message: `Đơn chưa đạt giá trị tối thiểu để dùng điểm (${config.minOrderAmount.toString()}đ).`,
        code: 'ORDER_POINT_MIN_AMOUNT',
      });
    }

    const pointDiscountAmount = new Prisma.Decimal(
      computed.actualDiscountMoney,
    );
    const finalAmount = new Prisma.Decimal(computed.finalAmount);

    // Trước đây chỉ ghi pointsReserved mà không khoá điểm: cùng số điểm áp được cho nhiều đơn,
    // và lúc chốt đơn sẽ nhả nhầm khoá của đơn khác. Giờ nhả phần đã giữ trước đó rồi khoá lại
    // đúng số mới — lockPointsTx tự báo lỗi nếu không đủ điểm khả dụng.
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({
        where: { id: orderId },
        select: { pointsReserved: true },
      });
      if (current && current.pointsReserved > 0) {
        await this.pointService.unlockPointsTx(tx, userId, current.pointsReserved);
      }
      await this.pointService.lockPointsTx(tx, userId, computed.pointsToSpend);
      return tx.order.update({
        where: { id: orderId },
        data: {
          pointDiscountAmount,
          pointsReserved: computed.pointsToSpend,
          finalAmount,
        },
        include: {
          items: { orderBy: { id: 'asc' } },
          address: true,
          table: true,
        },
      });
    });
  }

  /**
   * Admin POS: apply point discount at order creation time (bypasses payment-status check).
   * If spendImmediately=true (order was created as paid), points are spent in the same tx.
   */
  async applyForAdminCreate(
    userId: string,
    orderId: string,
    pointToUse: number,
    spendImmediately: boolean,
  ): Promise<void> {
    if (pointToUse < 1) return;

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order || order.userId !== userId) return;

    const config = await this.pointPolicy.getActiveConfigRaw();
    if (!config || !config.isActive) return;

    const computed = this.compute(order, config, pointToUse);
    if (!computed.meetsMinOrderAmount || computed.pointsToSpend < 1) return;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { pointBalance: true },
    });
    if (!user || user.pointBalance < computed.pointsToSpend) return;

    const pointDiscountAmount = new Prisma.Decimal(
      computed.actualDiscountMoney,
    );
    const finalAmount = new Prisma.Decimal(computed.finalAmount);

    if (spendImmediately) {
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: orderId },
          data: {
            pointDiscountAmount,
            finalAmount,
            pointsConsumed: computed.pointsToSpend,
          },
        });
        if (computed.pointsToSpend > 0 && userId) {
          // Đơn đã thanh toán ngay: trừ thẳng, không nhả khoá của đơn khác.
          await this.pointService.spendPointsTx(
            tx,
            userId,
            computed.pointsToSpend,
            {
              source: PointSource.order,
              referenceId: orderId,
            },
          );
        }
      });
    } else {
      await this.prisma.$transaction(async (tx) => {
        await this.pointService.lockPointsTx(tx, userId, computed.pointsToSpend);
        await tx.order.update({
          where: { id: orderId },
          data: {
            pointDiscountAmount,
            finalAmount,
            pointsReserved: computed.pointsToSpend,
          },
        });
      });
    }
  }

  private compute(
    order: {
      totalAmount: Prisma.Decimal;
      discountAmount: Prisma.Decimal;
      shippingFee: Prisma.Decimal;
    },
    config: {
      pointRate: number;
      maxUsagePercent: Prisma.Decimal;
      minOrderAmountToSpend: Prisma.Decimal;
    },
    pointToUse: number,
  ): OrderPointComputation {
    const baseSubtotal = order.totalAmount.sub(order.discountAmount);
    const pointRate = new Prisma.Decimal(config.pointRate);
    const maxUsable = baseSubtotal.mul(config.maxUsagePercent).div(100);
    const moneyFromPoints = pointRate.mul(pointToUse);
    const capped = moneyFromPoints.lessThan(maxUsable)
      ? moneyFromPoints
      : maxUsable;
    const pointsToSpend = Math.floor(Number(capped.div(pointRate).toString()));
    const actualDiscountMoney = pointRate.mul(pointsToSpend);
    const finalAmount = baseSubtotal
      .sub(actualDiscountMoney)
      .add(order.shippingFee);

    const meetsMinOrderAmount = baseSubtotal.greaterThanOrEqualTo(
      config.minOrderAmountToSpend,
    );

    return {
      baseSubtotalBeforePoints: baseSubtotal.toString(),
      maxUsableMoney: maxUsable.toString(),
      moneyFromPoints: moneyFromPoints.toString(),
      actualDiscountMoney: actualDiscountMoney.toString(),
      pointsToSpend,
      finalAmount: finalAmount.toString(),
      meetsMinOrderAmount,
    };
  }

  private async loadOrderForPoints(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
    });
    if (!order) {
      throw new NotFoundException({
        message: 'Không tìm thấy đơn.',
        code: 'ORDER_NOT_FOUND',
      });
    }
    if (order.status === OrderStatus.cancelled) {
      throw new BadRequestException({
        message: 'Đơn đã hủy, không áp dụng điểm.',
        code: 'ORDER_POINT_CANCELLED',
      });
    }
    if (order.paymentStatus !== PaymentStatus.pending) {
      throw new BadRequestException({
        message: 'Chỉ áp dụng điểm khi đơn chưa thanh toán.',
        code: 'ORDER_POINT_NOT_PENDING_PAYMENT',
      });
    }
    if (order.pointsConsumed > 0) {
      throw new BadRequestException({
        message: 'Điểm đã được trừ cho đơn này.',
        code: 'ORDER_POINT_ALREADY_CONSUMED',
      });
    }
    if (await isGroupPromoOrder(this.prisma, order.id)) {
      throw new BadRequestException({
        message: 'Đơn nhóm không áp dụng dùng điểm UjCha.',
        code: 'GROUP_ORDER_POINTS_NOT_ALLOWED',
      });
    }
    return order;
  }
}
