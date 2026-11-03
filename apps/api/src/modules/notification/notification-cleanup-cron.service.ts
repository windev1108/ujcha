import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_VISIBLE_LIMIT } from './notification.service';

/** Xoá theo lô để không khoá bảng lâu khi tồn đọng nhiều. */
const DELETE_BATCH = 5000;

/**
 * Người dùng chỉ xem được NOTIFICATION_VISIBLE_LIMIT thông báo mới nhất (theo updatedAt) —
 * phần cũ hơn không bao giờ hiện lại nên xoá đi. upsertOrderNotification vẫn chạy đúng:
 * không tìm thấy bản cũ thì tạo mới.
 */
@Injectable()
export class NotificationCleanupCronService {
  private readonly logger = new Logger(NotificationCleanupCronService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('30 3 * * *', { name: 'notification-cleanup', timeZone: 'Asia/Ho_Chi_Minh' })
  async pruneOldNotifications() {
    try {
      let total = 0;
      for (;;) {
        const deleted = await this.prisma.$executeRaw`
          DELETE FROM "Notification" n
          USING (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY "userId" ORDER BY "updatedAt" DESC, id DESC
              ) AS rn
              FROM "Notification"
              WHERE "userId" IN (
                SELECT "userId" FROM "Notification"
                GROUP BY "userId"
                HAVING COUNT(*) > ${NOTIFICATION_VISIBLE_LIMIT}
              )
            ) ranked
            WHERE rn > ${NOTIFICATION_VISIBLE_LIMIT}
            LIMIT ${DELETE_BATCH}
          ) old
          WHERE n.id = old.id
        `;
        total += deleted;
        if (deleted < DELETE_BATCH) break;
      }
      if (total > 0) this.logger.log(`Đã xoá ${total} thông báo cũ ngoài ${NOTIFICATION_VISIBLE_LIMIT} bản mới nhất.`);
    } catch (err) {
      this.logger.error('Notification cleanup job failed', err);
    }
  }
}
