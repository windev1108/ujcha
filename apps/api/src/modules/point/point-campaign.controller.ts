import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { currentOccurrenceEnd, findLiveCampaign } from './point-campaign.schedule';

@ApiTags('campaigns')
@Controller('campaigns')
export class PointCampaignController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('active')
  @ApiOperation({ summary: 'Campaign tích điểm đang chạy + config nền (public)' })
  async getActiveCampaign() {
    const now = new Date();

    const [config, campaign] = await Promise.all([
      this.prisma.pointConfig.findFirst({ where: { isActive: true } }),
      findLiveCampaign(this.prisma, now),
    ]);

    if (!campaign) return null;

    return {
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
    };
  }
}
