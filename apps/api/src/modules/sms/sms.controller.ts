import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { SmsService } from './sms.service';

@Controller('sms/webhook')
export class SmsWebhookController {
  constructor(private readonly sms: SmsService) {}

  @Post('textbee')
  @HttpCode(200)
  async handle(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-signature') signature?: string,
  ) {
    this.sms.verifyWebhookSignature(req.rawBody!, signature);
    await this.sms.applyStatusEvent(JSON.parse(req.rawBody!.toString('utf8')));
    return { ok: true };
  }
}
