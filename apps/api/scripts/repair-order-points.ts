/**
 * Sửa dữ liệu điểm do 3 lỗi cũ (đã fix trong code):
 *   A. Đơn đã hoàn thành / đã thanh toán nhưng điểm khách giữ cho đơn chưa bị trừ
 *      (shipper giao xong, hoặc admin chỉ chuyển "Hoàn thành" mà không chọn "đã thanh toán").
 *   B. Webhook chuyển khoản gắn giao dịch trừ điểm với mã NGƯỜI DÙNG thay vì mã ĐƠN, nên từ
 *      đơn chuyển khoản thứ 2 của cùng khách, điểm được nhả ra mà không bị trừ.
 *
 * Mặc định chỉ LIỆT KÊ. Thêm --apply để sửa thật:
 *   pnpm --filter api exec ts-node -r tsconfig-paths/register scripts/repair-order-points.ts
 *   pnpm --filter api exec ts-node -r tsconfig-paths/register scripts/repair-order-points.ts --apply
 *
 * Khách đã tiêu mất số điểm lẽ ra bị trừ thì không trừ được (không cho số dư âm) — script
 * liệt kê riêng để quán quyết định.
 */
import { PaymentType, PointSource, PointTransactionType, PrismaClient } from '@prisma/client';
import { PointService } from '../src/modules/point/point.service';

const APPLY = process.argv.includes('--apply');
const prisma = new PrismaClient();
const points = new PointService(prisma as never);

async function main() {
  console.log(APPLY ? '== CHẾ ĐỘ SỬA THẬT ==' : '== CHỈ LIỆT KÊ (thêm --apply để sửa) ==');

  // ── A. Đơn xong nhưng điểm vẫn đang giữ ──────────────────────────────────────
  const stuck = await prisma.order.findMany({
    where: {
      pointsReserved: { gt: 0 },
      userId: { not: null },
      OR: [{ status: 'completed' }, { paymentStatus: 'paid' }],
    },
    select: { id: true, paymentCode: true, userId: true, pointsReserved: true, status: true },
    orderBy: { createdAt: 'asc' },
  });
  console.log(`\n[A] Đơn đã xong nhưng chưa trừ điểm đã giữ: ${stuck.length}`);
  for (const o of stuck) {
    const line = `  ${o.paymentCode} · ${o.status} · ${o.pointsReserved} điểm`;
    if (!APPLY) {
      console.log(line);
      continue;
    }
    try {
      const spent = await prisma.$transaction((tx) => points.settleOrderReservedPointsTx(tx, o.id));
      console.log(`${line} → đã trừ ${spent}`);
    } catch (err) {
      console.log(`${line} → KHÔNG trừ được: ${(err as Error).message}`);
    }
  }

  // ── B. Lỗi webhook: giao dịch trừ điểm gắn mã người dùng ──────────────────────
  const userRefSpends = await prisma.pointTransaction.findMany({
    where: { type: PointTransactionType.spend, source: PointSource.order },
    select: { id: true, userId: true, referenceId: true, amount: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const wrongRef = userRefSpends.filter((s) => s.referenceId === s.userId);
  const affectedUsers = [...new Set(wrongRef.map((s) => s.userId))];
  console.log(`\n[B] Giao dịch trừ điểm gắn nhầm mã người dùng: ${wrongRef.length} (khách: ${affectedUsers.length})`);

  for (const userId of affectedUsers) {
    const spentOrderIds = new Set(
      userRefSpends.filter((s) => s.userId === userId && s.referenceId).map((s) => s.referenceId!),
    );
    // Đơn chuyển khoản đã ghi nhận dùng điểm nhưng không có giao dịch trừ điểm gắn đúng mã đơn.
    const orders = await prisma.order.findMany({
      where: { userId, paymentType: PaymentType.bank_transfer, pointsConsumed: { gt: 0 } },
      select: { id: true, paymentCode: true, pointsConsumed: true, paidAt: true, createdAt: true },
      orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
    });
    const unlinked = orders.filter((o) => !spentOrderIds.has(o.id));
    const fingerprints = wrongRef.filter((s) => s.userId === userId);

    for (const o of unlinked) {
      // Giao dịch gắn nhầm (theo thứ tự thời gian) là của các đơn đầu tiên → gắn lại cho đúng đơn.
      const fp = fingerprints.findIndex((s) => s.amount === o.pointsConsumed);
      if (fp >= 0) {
        const tx = fingerprints.splice(fp, 1)[0];
        console.log(`  ${o.paymentCode}: đã trừ ${o.pointsConsumed} điểm nhưng gắn nhầm mã → gắn lại cho đơn`);
        if (APPLY) {
          await prisma.pointTransaction.update({ where: { id: tx.id }, data: { referenceId: o.id } });
        }
        continue;
      }
      console.log(`  ${o.paymentCode}: CHƯA trừ ${o.pointsConsumed} điểm`);
      if (!APPLY) continue;
      try {
        await prisma.$transaction((tx) =>
          points.spendPointsTx(tx, userId, o.pointsConsumed, { source: PointSource.order, referenceId: o.id }),
        );
        console.log(`    → đã trừ ${o.pointsConsumed}`);
      } catch (err) {
        console.log(`    → KHÔNG trừ được (khách không còn đủ điểm?): ${(err as Error).message}`);
      }
    }
  }

  console.log(APPLY ? '\nXong.' : '\nChưa thay đổi gì. Kiểm tra danh sách rồi chạy lại với --apply.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
