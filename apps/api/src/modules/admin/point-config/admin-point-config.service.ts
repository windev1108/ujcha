import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CAMPAIGN_RECURRENCES,
  HHMM,
  findLiveCampaign,
  type CampaignRecurrence,
} from '../../point/point-campaign.schedule';
import { CreatePointCampaignDto } from './dto/create-point-campaign.dto';
import { UpdatePointCampaignDto } from './dto/update-point-campaign.dto';
import { UpdatePointConfigDto } from './dto/update-point-config.dto';

function dec(n: number | Prisma.Decimal) {
  return new Prisma.Decimal(n);
}

@Injectable()
export class AdminPointConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrentConfig() {
    const now = new Date();

    const config = await this.prisma.pointConfig.findFirst({
      where: { isActive: true },
    });
    if (!config) {
      throw new NotFoundException({
        message: 'Chưa có cấu hình điểm đang active.',
        code: 'POINT_CONFIG_NO_ACTIVE',
      });
    }

    const activeCampaign = await findLiveCampaign(this.prisma, now);
    const effectiveEarnPercent = activeCampaign
      ? activeCampaign.earnPercent
      : config.earnPercent;

    return {
      config: this.serializeConfig(config),
      activeCampaign: activeCampaign
        ? this.serializeCampaign(activeCampaign)
        : null,
      earnPercentSource: activeCampaign
        ? ('campaign' as const)
        : ('config' as const),
      effectiveEarnPercent: effectiveEarnPercent.toString(),
    };
  }

  async updateConfig(id: string, dto: UpdatePointConfigDto) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.pointConfig.findUnique({ where: { id } });
      if (!existing) {
        throw new NotFoundException({
          message: 'Không tìm thấy PointConfig.',
          code: 'POINT_CONFIG_NOT_FOUND',
        });
      }

      if (dto.isActive === false) {
        const otherActive = await tx.pointConfig.count({
          where: { isActive: true, id: { not: id } },
        });
        if (otherActive === 0) {
          throw new BadRequestException({
            message: 'Phải giữ ít nhất một cấu hình đang active.',
            code: 'POINT_CONFIG_MUST_KEEP_ONE_ACTIVE',
          });
        }
      }

      if (dto.isActive === true) {
        await tx.pointConfig.updateMany({ data: { isActive: false } });
      }

      const data: Prisma.PointConfigUpdateInput = {};
      if (dto.pointRate !== undefined) data.pointRate = dto.pointRate;
      if (dto.earnPercent !== undefined)
        data.earnPercent = dec(dto.earnPercent);
      if (dto.maxUsagePercent !== undefined) {
        data.maxUsagePercent = dec(dto.maxUsagePercent);
      }
      if (dto.minOrderAmount !== undefined) {
        data.minOrderAmount = dec(dto.minOrderAmount);
      }
      if (dto.minOrderAmountToSpend !== undefined) {
        data.minOrderAmountToSpend = dec(dto.minOrderAmountToSpend);
      }
      if (dto.delayHours !== undefined) data.delayHours = dto.delayHours;
      if (dto.expireDays !== undefined) data.expireDays = dto.expireDays;
      if (dto.isActive !== undefined) data.isActive = dto.isActive;

      const updated = await tx.pointConfig.update({
        where: { id },
        data,
      });

      return this.serializeConfig(updated);
    });
  }

  async getStats() {
    const [sumBalance, usersWithPoints, membersVerified] = await Promise.all([
      this.prisma.user.aggregate({
        _sum: { pointBalance: true },
      }),
      this.prisma.user.count({
        where: { pointBalance: { gt: 0 } },
      }),
      this.prisma.user.count({
        where: { phoneVerifiedAt: { not: null } },
      }),
    ]);

    return {
      totalPointsInCirculation: sumBalance._sum.pointBalance ?? 0,
      usersWithPoints,
      membersVerified,
    };
  }

  async getAllCampaigns() {
    const rows = await this.prisma.pointCampaign.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => this.serializeCampaign(c));
  }

  async createCampaign(dto: CreatePointCampaignDto) {
    const schedule = this.normalizeSchedule({
      startAt: new Date(dto.startAt),
      endAt: dto.endAt ? new Date(dto.endAt) : null,
      recurrence: dto.recurrence ?? 'none',
      weekdays: dto.weekdays ?? [],
      dailyStart: dto.dailyStart ?? null,
      dailyEnd: dto.dailyEnd ?? null,
    });

    const created = await this.prisma.pointCampaign.create({
      data: {
        name: dto.name,
        earnPercent: dec(dto.earnPercent),
        ...schedule,
        isActive: dto.isActive ?? true,
      },
    });
    return this.serializeCampaign(created);
  }

  async updateCampaign(id: string, dto: UpdatePointCampaignDto) {
    const existing = await this.prisma.pointCampaign.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException({
        message: 'Không tìm thấy campaign.',
        code: 'POINT_CAMPAIGN_NOT_FOUND',
      });
    }

    // Gộp lịch mới với lịch cũ rồi kiểm tra cả bộ — tránh lưu lịch nửa vời (vd. weekly không có thứ nào).
    const schedule = this.normalizeSchedule({
      startAt: dto.startAt !== undefined ? new Date(dto.startAt) : existing.startAt,
      endAt: dto.endAt !== undefined ? (dto.endAt ? new Date(dto.endAt) : null) : existing.endAt,
      recurrence: dto.recurrence ?? existing.recurrence,
      weekdays: dto.weekdays ?? existing.weekdays,
      dailyStart: dto.dailyStart !== undefined ? dto.dailyStart : existing.dailyStart,
      dailyEnd: dto.dailyEnd !== undefined ? dto.dailyEnd : existing.dailyEnd,
    });

    const data: Prisma.PointCampaignUpdateInput = { ...schedule };
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.earnPercent !== undefined) data.earnPercent = dec(dto.earnPercent);
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    const updated = await this.prisma.pointCampaign.update({
      where: { id },
      data,
    });
    return this.serializeCampaign(updated);
  }

  async toggleCampaign(id: string) {
    const existing = await this.prisma.pointCampaign.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException({
        message: 'Không tìm thấy campaign.',
        code: 'POINT_CAMPAIGN_NOT_FOUND',
      });
    }

    const updated = await this.prisma.pointCampaign.update({
      where: { id },
      data: { isActive: !existing.isActive },
    });
    return this.serializeCampaign(updated);
  }

  /** Xoá hẳn campaign — không bảng nào tham chiếu tới campaign nên không ảnh hưởng điểm đã cộng. */
  async deleteCampaign(id: string) {
    const res = await this.prisma.pointCampaign.deleteMany({ where: { id } });
    if (res.count === 0) {
      throw new NotFoundException({
        message: 'Không tìm thấy campaign.',
        code: 'POINT_CAMPAIGN_NOT_FOUND',
      });
    }
    return { ok: true };
  }

  private normalizeSchedule(input: {
    startAt: Date;
    endAt: Date | null;
    recurrence: string;
    weekdays: number[];
    dailyStart: string | null;
    dailyEnd: string | null;
  }) {
    const fail = (code: string, message: string): never => {
      throw new BadRequestException({ code, message });
    };
    const recurrence = input.recurrence as CampaignRecurrence;
    if (!CAMPAIGN_RECURRENCES.includes(recurrence)) {
      fail('POINT_CAMPAIGN_INVALID_RECURRENCE', 'Kiểu lặp lại không hợp lệ.');
    }
    if (Number.isNaN(input.startAt.getTime())) {
      fail('POINT_CAMPAIGN_INVALID_WINDOW', 'Thời gian bắt đầu không hợp lệ.');
    }
    if (recurrence === 'none' && !input.endAt) {
      fail('POINT_CAMPAIGN_END_REQUIRED', 'Chiến dịch một lần cần thời gian kết thúc.');
    }
    if (input.endAt && input.startAt >= input.endAt) {
      fail('POINT_CAMPAIGN_INVALID_WINDOW', 'endAt phải sau startAt.');
    }
    const weekdays = [...new Set(input.weekdays)].sort((x, y) => x - y);
    if (recurrence === 'weekly' && (weekdays.length === 0 || weekdays.some((d) => d < 1 || d > 7))) {
      fail('POINT_CAMPAIGN_WEEKDAYS_REQUIRED', 'Chọn ít nhất một thứ trong tuần.');
    }
    const start = input.dailyStart?.trim() || null;
    const end = input.dailyEnd?.trim() || null;
    if (recurrence !== 'none' && (start || end)) {
      if (!start || !end || !HHMM.test(start) || !HHMM.test(end)) {
        fail('POINT_CAMPAIGN_INVALID_HOURS', 'Khung giờ phải có đủ giờ bắt đầu và kết thúc (HH:mm).');
      }
      if (start! >= end!) {
        fail('POINT_CAMPAIGN_INVALID_HOURS', 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.');
      }
    }
    return {
      startAt: input.startAt,
      endAt: input.endAt,
      recurrence,
      weekdays: recurrence === 'weekly' ? weekdays : [],
      dailyStart: recurrence === 'none' ? null : start,
      dailyEnd: recurrence === 'none' ? null : end,
    };
  }

  private serializeConfig(row: {
    id: string;
    pointRate: number;
    earnPercent: Prisma.Decimal;
    maxUsagePercent: Prisma.Decimal;
    minOrderAmount: Prisma.Decimal;
    minOrderAmountToSpend: Prisma.Decimal;
    delayHours: number;
    expireDays: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      pointRate: row.pointRate,
      earnPercent: row.earnPercent.toString(),
      maxUsagePercent: row.maxUsagePercent.toString(),
      minOrderAmount: row.minOrderAmount.toString(),
      minOrderAmountToSpend: row.minOrderAmountToSpend.toString(),
      delayHours: row.delayHours,
      expireDays: row.expireDays,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private serializeCampaign(row: {
    id: string;
    name: string;
    earnPercent: Prisma.Decimal;
    startAt: Date;
    endAt: Date | null;
    recurrence: string;
    weekdays: number[];
    dailyStart: string | null;
    dailyEnd: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      name: row.name,
      earnPercent: row.earnPercent.toString(),
      startAt: row.startAt.toISOString(),
      endAt: row.endAt?.toISOString() ?? null,
      recurrence: row.recurrence,
      weekdays: row.weekdays,
      dailyStart: row.dailyStart,
      dailyEnd: row.dailyEnd,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
