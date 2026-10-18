import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { SmsService } from './sms.service';
import { SmsWebhookController } from './sms.controller';

@Module({
  imports: [PrismaModule, ConfigModule],
  providers: [SmsService],
  controllers: [SmsWebhookController],
  exports: [SmsService],
})
export class SmsModule {}
