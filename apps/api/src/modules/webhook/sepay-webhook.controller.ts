import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  type RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SepayWebhookPayloadDto } from './dto/sepay-webhook-payload.dto';
import { SepayWebhookService } from './sepay-webhook.service';
import { GroupCollectionService } from '../group-order/group-collection.service';

@ApiTags('webhooks')
@Controller('webhooks')
export class SepayWebhookController {
  constructor(
    private readonly service: SepayWebhookService,
    private readonly collections: GroupCollectionService,
  ) {}

  /**
   * Webhook SePay của tài khoản CHỦ NHÓM (phòng thu tiền, tuỳ chọn) — tự xác nhận thành viên chuyển
   * khoản trả lại chủ nhóm. Xác thực bằng API key riêng của chủ nhóm (header `Authorization: Apikey <key>`).
   */
  @Post('sepay/host/:webhookToken')
  @HttpCode(200)
  @ApiOperation({ summary: 'SePay webhook — tài khoản nhận tiền của chủ nhóm (phòng thu tiền)' })
  handleHostWebhook(
    @Param('webhookToken') webhookToken: string,
    @Body() payload: SepayWebhookPayloadDto,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    return this.collections.handleHostWebhook(webhookToken, authHeader, payload);
  }

  @Post('sepay')
  @HttpCode(200)
  @ApiOperation({
    summary: 'SePay payment webhook',
    description:
      'Nhận thông báo giao dịch từ SePay. Tự động đối soát paymentCode trong nội dung CK và cập nhật trạng thái đơn hàng.',
  })
  async handleSepayWebhook(
    @Body() payload: SepayWebhookPayloadDto,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const rawBody = req.rawBody?.toString('utf8') ?? JSON.stringify(payload);
    return this.service.handle(payload, rawBody, authHeader);
  }
}
