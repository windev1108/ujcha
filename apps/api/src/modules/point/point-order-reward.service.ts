import { Injectable, Logger } from '@nestjs/common';
import {
  OrderStatus,
  PointSource,
  PointTransactionType,
  Prisma,
} from '@prisma/client';
import { isGroupPromoOrder } from '../group-promo/group-promo.orders';
import { PrismaService } from '../prisma/prisma.service';
import {
  PointPolicyService,
  type ResolvedPointPolicy,
} from './point-policy.service';
import { PointService } from './point.service';

@Injectable()
export class PointOrderRewardService {
  private readonly logger = new Logger(PointOrderRewardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pointPolicy: PointPolicyService,
    private readonly pointService: PointService,
  ) {}

  /**
   * Gọi sau khi đơn chuyển sang `completed`: tích điểm một lần / đơn (idempotent).
   * Đơn nhóm (và đơn đổi ly thưởng chủ nhóm) không tích điểm — chủ nhóm nhận ly
   * miễn phí thay thế (GroupHostRewardService).
   */
  async tryRewardOrderCompletion(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order || order.status !== OrderStatus.completed) {
      return;
    }

    if (!order.userId) {
      return;
    }

    if (await isGroupPromoOrder(this.prisma, orderId)) {
      return;
    }

    const policy = await this.pointPolicy.resolve(new Date());
    if (!policy) {
      return;
    }

    // Chỉ tích điểm trên giá trị sản phẩm, không bao gồm phí vận chuyển
    const productAmount = order.totalAmount
      .sub(order.discountAmount)
      .sub(order.pointDiscountAmount ?? new Prisma.Decimal(0));

    await this.rewardForAmount(
      order.userId,
      orderId,
      productAmount,
      order.updatedAt,
      policy,
    );
  }

  /**
   * Tích điểm cho một user dựa trên amount, idempotent theo (userId, orderId).
   */
  private async rewardForAmount(
    userId: string,
    orderId: string,
    amount: Prisma.Decimal,
    updatedAt: Date,
    policy: ResolvedPointPolicy,
  ): Promise<void> {
    const already = await this.prisma.pointTransaction.findFirst({
      where: {
        userId,
        type: PointTransactionType.earn,
        source: PointSource.order,
        referenceId: orderId,
      },
      select: { id: true },
    });
    if (already) return;

    if (amount.lessThan(policy.minOrderAmount)) return;

    const earnedDecimal = amount
      .mul(policy.effectiveEarnPercent)
      .div(100)
      .div(policy.pointRate);
    const points = Math.floor(Number(earnedDecimal.toString()));
    if (points < 1) return;

    const baseMs = updatedAt.getTime();
    const usableFrom = new Date(baseMs + policy.delayHours * 60 * 60 * 1000);
    const expiresAt =
      policy.expireDays > 0
        ? new Date(baseMs + policy.expireDays * 24 * 60 * 60 * 1000)
        : null;

    try {
      await this.pointService.earnPoints(
        userId,
        points,
        PointSource.order,
        orderId,
        {
          expiresAt,
          usableFrom: policy.delayHours > 0 ? usableFrom : null,
        },
      );
    } catch (err) {
      this.logger.error(
        `Point earn failed for user ${userId} order ${orderId}: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
}
