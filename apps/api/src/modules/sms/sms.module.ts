import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { SmsService } from './sms.service';
import { SmsWebhookController } from './sms.controller';
import { SmsStatusController } from './sms-status.controller';

@Module({
  imports: [PrismaModule, ConfigModule],
  providers: [SmsService],
  controllers: [SmsWebhookController, SmsStatusController],
  exports: [SmsService],
})
export class SmsModule {}
