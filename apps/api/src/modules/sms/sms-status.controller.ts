import { Controller, Get, Param } from '@nestjs/common';
import { SmsService } from './sms.service';

@Controller('sms')
export class SmsStatusController {
  constructor(private readonly sms: SmsService) {}

  @Get('status/:id')
  status(@Param('id') id: string) {
    return this.sms.getStatus(id);
  }
}