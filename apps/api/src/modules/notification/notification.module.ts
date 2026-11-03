import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationGateway } from './notification.gateway';
import { NotificationService } from './notification.service';
import { NotificationController } from './notification.controller';
import { NotificationCleanupCronService } from './notification-cleanup-cron.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
  ],
  controllers: [NotificationController],
  providers: [NotificationGateway, NotificationService, NotificationCleanupCronService],
  exports: [NotificationService],
})
export class NotificationModule {}
