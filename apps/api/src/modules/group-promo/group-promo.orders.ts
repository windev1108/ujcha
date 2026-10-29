import { GroupHostRewardStatus, Prisma } from '@prisma/client';

/*
 * Không import service nào ở đây: file này được order/point/admin dùng chung,
 * import service sẽ tạo vòng phụ thuộc với order.service.
 */

/**
 * Ly thưởng host được trừ ngay trong đơn nhóm; dòng GroupHostReward là sổ ghi nhận
 * (báo cáo + giới hạn số ly / 30 ngày). Đơn bị hủy → ghi nhận bị thu hồi để không
 * chiếm hạn mức của host.
 */
export async function revokeGroupHostRewardForOrderTx(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  await tx.groupHostReward.updateMany({
    where: { sourceOrderId: orderId, status: { not: GroupHostRewardStatus.revoked } },
    data: {
      status: GroupHostRewardStatus.revoked,
      revokedAt: new Date(),
      revokeReason: 'source_order_cancelled',
    },
  });
}

/** Đơn nhóm hoặc đơn đổi ly thưởng nhóm — không bao giờ tích/dùng điểm UjCha. */
export async function isGroupPromoOrder(
  prisma: {
    groupOrder: Pick<Prisma.TransactionClient['groupOrder'], 'findFirst'>;
    groupHostReward: Pick<Prisma.TransactionClient['groupHostReward'], 'findFirst'>;
  },
  orderId: string,
): Promise<boolean> {
  const [go, reward] = await Promise.all([
    prisma.groupOrder.findFirst({ where: { orderId }, select: { id: true } }),
    prisma.groupHostReward.findFirst({
      where: { redeemedOrderId: orderId },
      select: { id: true },
    }),
  ]);
  return !!go || !!reward;
}

export function participantItemsSubtotal(
  items: Array<{ unitPrice: Prisma.Decimal | number | string; quantity: number; toppingsJson: Prisma.JsonValue }>,
): number {
  let total = 0;
  for (const item of items) {
    const toppings = Array.isArray(item.toppingsJson) ? item.toppingsJson : [];
    const toppingSum = toppings.reduce<number>((s, t) => {
      const price = t && typeof t === 'object' && !Array.isArray(t) ? Number((t as { price?: unknown }).price ?? 0) : 0;
      return s + (Number.isFinite(price) ? price : 0);
    }, 0);
    total += (Number(item.unitPrice) + toppingSum) * item.quantity;
  }
  return Math.round(total);
}

