import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { OrderStatus, PaymentStatus, PointSource, Prisma } from '@prisma/client';
import { AdminGroupOrderController } from '../admin/group-order/admin-group-order.controller';
import { AdminJwtGuard } from '../admin/auth/admin-jwt.guard';
import { GroupOrderController } from '../group-order/group-order.controller';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { OrderPointApplyService } from '../order/order-point-apply.service';
import { PointOrderRewardService } from '../point/point-order-reward.service';

const policy = {
  effectiveEarnPercent: 10,
  pointRate: 1000,
  minOrderAmount: new Prisma.Decimal(0),
  delayHours: 0,
  expireDays: 0,
};

function completedOrder(over: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    userId: 'u1',
    status: OrderStatus.completed,
    paymentStatus: PaymentStatus.paid,
    totalAmount: new Prisma.Decimal(200_000),
    discountAmount: new Prisma.Decimal(0),
    pointDiscountAmount: new Prisma.Decimal(0),
    finalAmount: new Prisma.Decimal(200_000),
    shippingFee: new Prisma.Decimal(0),
    pointsConsumed: 0,
    paymentCode: 'UJCHA-1',
    completedAt: new Date(),
    updatedAt: new Date(),
    ...over,
  };
}

function prismaFor(link: { group?: boolean; redemption?: boolean }) {
  return {
    order: {
      findUnique: jest.fn().mockResolvedValue(completedOrder()),
      findFirst: jest.fn().mockResolvedValue(completedOrder({ status: OrderStatus.pending, paymentStatus: PaymentStatus.pending })),
    },
    groupOrder: { findFirst: jest.fn().mockResolvedValue(link.group ? { id: 'go' } : null) },
    groupHostReward: { findFirst: jest.fn().mockResolvedValue(link.redemption ? { id: 'r' } : null) },
    pointTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
  };
}

describe('Ujcha Point isolation for group orders', () => {
  describe('earning on completion', () => {
    function run(link: { group?: boolean; redemption?: boolean }) {
      const prisma = prismaFor(link);
      const pointService = { earnPoints: jest.fn().mockResolvedValue({}) };
      const pointPolicy = { resolve: jest.fn().mockResolvedValue(policy) };
      const svc = new PointOrderRewardService(prisma as never, pointPolicy as never, pointService as never);
      return { svc, pointService };
    }

    it('ordinary orders still earn points exactly as before', async () => {
      const { svc, pointService } = run({});
      await svc.tryRewardOrderCompletion('o1');
      expect(pointService.earnPoints).toHaveBeenCalledWith('u1', 20, PointSource.order, 'o1', expect.anything());
    });

    it('group orders never earn points, including retries', async () => {
      const { svc, pointService } = run({ group: true });
      await svc.tryRewardOrderCompletion('o1');
      await svc.tryRewardOrderCompletion('o1');
      expect(pointService.earnPoints).not.toHaveBeenCalled();
    });

    it('host free-drink redemption orders never earn points', async () => {
      const { svc, pointService } = run({ redemption: true });
      await svc.tryRewardOrderCompletion('o1');
      expect(pointService.earnPoints).not.toHaveBeenCalled();
    });
  });

  describe('loyalty QR claim', () => {
    function svc(link: { group?: boolean }) {
      const prisma = prismaFor(link);
      const pointService = { earnPoints: jest.fn().mockResolvedValue({}) };
      const pointPolicy = { resolve: jest.fn().mockResolvedValue(policy) };
      const notifications = { createAndEmit: jest.fn().mockResolvedValue({}) };
      return {
        loyalty: new LoyaltyService(prisma as never, pointPolicy as never, pointService as never, notifications as never),
        pointService,
      };
    }

    it('rejects claiming points for a group order', async () => {
      const { loyalty, pointService } = svc({ group: true });
      await expect(loyalty.claimPoints('UJCHA-1', 'u2')).rejects.toBeInstanceOf(BadRequestException);
      expect(pointService.earnPoints).not.toHaveBeenCalled();
    });

    it('ordinary orders can still be claimed', async () => {
      const { loyalty, pointService } = svc({});
      await loyalty.claimPoints('UJCHA-1', 'u2');
      expect(pointService.earnPoints).toHaveBeenCalledTimes(1);
    });
  });

  describe('spending points on an existing order', () => {
    it('rejects group orders and allows ordinary ones', async () => {
      const config = { isActive: true, pointRate: new Prisma.Decimal(1000), maxUsagePercent: new Prisma.Decimal(50), minOrderAmountToSpend: new Prisma.Decimal(0) };
      const make = (group: boolean) => {
        const prisma = { ...prismaFor({ group }), user: { findUnique: jest.fn().mockResolvedValue({ pointBalance: 100 }) } };
        const pointPolicy = { getActiveConfigRaw: jest.fn().mockResolvedValue(config) };
        return new OrderPointApplyService(prisma as never, pointPolicy as never, {} as never);
      };
      const err = await make(true).preview('u1', 'o1', 10).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(((err as BadRequestException).getResponse() as { code: string }).code).toBe('GROUP_ORDER_POINTS_NOT_ALLOWED');
      await expect(make(false).preview('u1', 'o1', 10)).resolves.toEqual(expect.objectContaining({ pointBalance: 100 }));
    });
  });

  describe('configuration authorization', () => {
    it('only the admin controller can write group config, behind AdminJwtGuard', () => {
      const guards = Reflect.getMetadata(GUARDS_METADATA, AdminGroupOrderController) as unknown[];
      expect(guards).toContain(AdminJwtGuard);
      const publicWrite = Object.getOwnPropertyNames(GroupOrderController.prototype).filter((name) =>
        /updateConfig|setMyPoints/.test(name),
      );
      expect(publicWrite).toEqual([]);
    });
  });
});
