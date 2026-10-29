import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { currentOccurrenceEnd, findLiveCampaign } from './point-campaign.schedule';

@ApiTags('promotions')
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Khuyến mãi đang chạy — campaign + point config (public)' })
  async getAll() {
    const now = new Date();

    const [config, campaign] = await Promise.all([
      this.prisma.pointConfig.findFirst({ where: { isActive: true } }),

      findLiveCampaign(this.prisma, now),
    ]);

    return {
      campaign: campaign
        ? {
            id: campaign.id,
            name: campaign.name,
            earnPercent: campaign.earnPercent.toString(),
            baseEarnPercent: config ? config.earnPercent.toString() : '0',
            pointRate: config ? config.pointRate : 100,
            startAt: campaign.startAt.toISOString(),
            // Campaign lặp lại: hết đợt hôm nay (để đếm ngược đúng), không phải ngày kết thúc chung.
            endAt: currentOccurrenceEnd(campaign, now)?.toISOString() ?? null,
            recurrence: campaign.recurrence,
            weekdays: campaign.weekdays,
            dailyStart: campaign.dailyStart,
            dailyEnd: campaign.dailyEnd,
          }
        : null,

      pointConfig: config
        ? { earnPercent: config.earnPercent.toString(), pointRate: config.pointRate }
        : null,
    };
  }
}
