import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, PaymentStatus, PointSource, PointTransactionType } from '@prisma/client';
import { isGroupPromoOrder } from '../group-promo/group-promo.orders';
import { PrismaService } from '../prisma/prisma.service';
import { PointPolicyService } from '../point/point-policy.service';
import { PointService } from '../point/point.service';
import { NotificationService } from '../notification/notification.service';
import { phoneContainsFilters } from '../../helper/phone';

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointPolicy: PointPolicyService,
    private readonly pointService: PointService,
    private readonly notificationService: NotificationService,
  ) { }

  async getOrderInfo(paymentCode: string) {
    const order = await this.prisma.order.findUnique({
      where: { paymentCode },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        finalAmount: true,
        shippingFee: true,
        paymentCode: true,
        type: true,
        completedAt: true,
        createdAt: true,
      },
    });

    if (!order) {
      throw new NotFoundException({ message: 'Không tìm thấy đơn hàng.', code: 'ORDER_NOT_FOUND' });
    }

    const alreadyClaimed = await this.prisma.pointTransaction.findFirst({
      where: {
        type: PointTransactionType.earn,
        source: PointSource.order,
        referenceId: order.id,
      },
      select: { id: true },
    });

    const policyCheckDate = order.completedAt ?? order.createdAt ?? new Date();
    const policy = await this.pointPolicy.resolve(policyCheckDate);
    let potentialPoints = 0;
    if (policy && !alreadyClaimed) {
      const eligibleAmount = order.finalAmount.sub(order.shippingFee);
      const earned = eligibleAmount
        .mul(policy.effectiveEarnPercent)
        .div(100)
        .div(policy.pointRate);
      potentialPoints = Math.max(0, Math.floor(Number(earned.toString())));
    }

    const isGroupOrder = await isGroupPromoOrder(this.prisma, order.id);
    const isEligible =
      !isGroupOrder &&
      order.status === OrderStatus.completed &&
      order.paymentStatus === PaymentStatus.paid &&
      !alreadyClaimed &&
      potentialPoints >= 0.1;

    return {
      paymentCode: order.paymentCode,
      status: order.status,
      paymentStatus: order.paymentStatus,
      finalAmount: order.finalAmount.toString(),
      type: order.type,
      createdAt: order.createdAt,
      isEligible,
      alreadyClaimed: !!alreadyClaimed,
      potentialPoints,
    };
  }

  async claimPoints(paymentCode: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { paymentCode } });
    if (!order) {
      throw new NotFoundException({ message: 'Không tìm thấy đơn hàng.', code: 'ORDER_NOT_FOUND' });
    }
    if (order.status !== OrderStatus.completed) {
      throw new BadRequestException({ message: 'Đơn chưa hoàn thành.', code: 'ORDER_NOT_COMPLETED' });
    }
    if (order.paymentStatus !== PaymentStatus.paid) {
      throw new BadRequestException({ message: 'Đơn chưa thanh toán.', code: 'ORDER_NOT_PAID' });
    }
    if (!order.completedAt) {
      throw new BadRequestException({ message: 'Thiếu thời điểm hoàn thành đơn.', code: 'ORDER_MISSING_COMPLETED_AT' });
    }
    if (await isGroupPromoOrder(this.prisma, order.id)) {
      throw new BadRequestException({ message: 'Đơn nhóm không áp dụng tích điểm UjCha.', code: 'GROUP_ORDER_POINTS_NOT_ALLOWED' });
    }
    const already = await this.prisma.pointTransaction.findFirst({
      where: {
        type: PointTransactionType.earn,
        source: PointSource.order,
        referenceId: order.id,
      },
    });
    if (already) {
      throw new BadRequestException({ message: 'Điểm đã được tích cho đơn này rồi.', code: 'POINTS_ALREADY_CLAIMED' });
    }

    const policy = await this.pointPolicy.resolve(order.completedAt);
    if (!policy) {
      throw new BadRequestException({ message: 'Chưa có chính sách tích điểm.', code: 'NO_POINT_POLICY' });
    }
    if (order.finalAmount.lessThan(policy.minOrderAmount)) {
      throw new BadRequestException({ message: 'Đơn không đủ điều kiện tích điểm.', code: 'ORDER_BELOW_MINIMUM' });
    }

    const eligibleAmount = order.finalAmount.sub(order.shippingFee);
    const earned = eligibleAmount
      .mul(policy.effectiveEarnPercent)
      .div(100)
      .div(policy.pointRate);
    const points = Math.floor(Number(earned.toString()));
    if (points < 1) {
      throw new BadRequestException({ message: 'Điểm tích lũy quá nhỏ.', code: 'INSUFFICIENT_POINTS' });
    }

    const now = Date.now();
    const usableFrom = policy.delayHours > 0 ? new Date(now + policy.delayHours * 3_600_000) : null;
    const expiresAt = policy.expireDays > 0 ? new Date(now + policy.expireDays * 86_400_000) : null;

    await this.pointService.earnPoints(userId, points, PointSource.order, order.id, { expiresAt, usableFrom });

    void this.notificationService.createAndEmit({
      userId,
      type: 'loyalty',
      title: 'Bạn vừa nhận được điểm thưởng!',
      content: `+${points} điểm đã được tích từ đơn hàng #${order.paymentCode}`,
      data: { paymentCode: order.paymentCode, points, notifKey: 'loyalty_earned' },
    });

    return { points, userId };
  }

  async searchUsers(q: string) {
    const qx = q?.trim();
    if (!qx || qx.length < 2) return [];

    return this.prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: qx, mode: 'insensitive' } },
          ...phoneContainsFilters(qx),
          { email: { contains: qx, mode: 'insensitive' } },
        ],
      },
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, email: true, phone: true, pointBalance: true },
    });
  }
}
