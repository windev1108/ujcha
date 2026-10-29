import { OrderStatus, PaymentType, PointSource } from '@prisma/client';
import { PointService } from './point.service';
import { ShipperService } from '../shipper/shipper.service';

function txWith(order: { userId: string | null; pointsReserved: number } | null, claimCount = 1) {
  return {
    order: {
      findUnique: jest.fn().mockResolvedValue(order),
      updateMany: jest.fn().mockResolvedValue({ count: claimCount }),
    },
  };
}

describe('PointService.settleOrderReservedPointsTx', () => {
  const service = new PointService({} as never);
  let spend: jest.SpyInstance;
  beforeEach(() => {
    spend = jest.spyOn(service, 'spendReservedPointsTx').mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('spends the reserved points against the ORDER id and marks them consumed', async () => {
    const tx = txWith({ userId: 'u1', pointsReserved: 50 });
    await expect(service.settleOrderReservedPointsTx(tx as never, 'o1')).resolves.toBe(50);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', pointsReserved: 50 },
      data: { pointsReserved: 0, pointsConsumed: 50 },
    });
    expect(spend).toHaveBeenCalledWith(tx, 'u1', 50, { source: PointSource.order, referenceId: 'o1' });
  });

  it('does nothing when another flow already settled the order (no double spend)', async () => {
    const tx = txWith({ userId: 'u1', pointsReserved: 50 }, 0);
    await expect(service.settleOrderReservedPointsTx(tx as never, 'o1')).resolves.toBe(0);
    expect(spend).not.toHaveBeenCalled();
  });

  it('skips orders without reserved points or without an account', async () => {
    await service.settleOrderReservedPointsTx(txWith({ userId: 'u1', pointsReserved: 0 }) as never, 'o1');
    await service.settleOrderReservedPointsTx(txWith({ userId: null, pointsReserved: 30 }) as never, 'o1');
    await service.settleOrderReservedPointsTx(txWith(null) as never, 'o1');
    expect(spend).not.toHaveBeenCalled();
  });
});

describe('ShipperService.completeDelivery', () => {
  it('settles the customer\'s reserved points in the same transaction that completes the order', async () => {
    const calls: string[] = [];
    const tx = {
      order: {
        update: jest.fn(async () => {
          calls.push('complete');
          return { userId: 'u1', paymentCode: 'UJCHA-1' };
        }),
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
    const pointService = {
      settleOrderReservedPointsTx: jest.fn(async () => {
        calls.push('settle');
        return 40;
      }),
    };
    const service = new ShipperService(
      prisma as never,
      { emitOrderStatusUpdated: jest.fn(), emitShipperOrderStatusUpdated: jest.fn() } as never,
      { tryRewardOrderCompletion: jest.fn().mockResolvedValue(undefined) } as never,
      pointService as never,
      {} as never,
    );
    jest.spyOn(service as never, 'assertShipperOwnsOrder' as never).mockResolvedValue({
      status: OrderStatus.arrived,
      paymentType: PaymentType.cash,
    } as never);
    jest.spyOn(service as never, 'notifyOrderUsers' as never).mockResolvedValue(undefined as never);

    await service.completeDelivery('s1', 'o1');

    expect(pointService.settleOrderReservedPointsTx).toHaveBeenCalledWith(tx, 'o1');
    expect(calls).toEqual(['settle', 'complete']);
  });
});
