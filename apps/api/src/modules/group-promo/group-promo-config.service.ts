import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  normalizeHostReward,
  normalizePolicy,
  normalizePromoConfig,
  validateHostReward,
  validatePolicy,
  validateTiers,
} from './group-promo.config';
import { isWithinWindow } from './group-promo.pricing';
import type {
  GroupDiscountTier,
  GroupHostRewardConfig,
  GroupPromoConfig,
  GroupPromoPolicy,
} from './group-promo.types';

export const GROUP_ORDER_CONFIG_KEY = 'ujcha:group-order:config';
const GROUP_ORDER_CONFIG_TTL = 60;

export interface GroupOrderSettings {
  id: string;
  isEnabled: boolean;
  expiryMinutes: number;
  limitParticipants: number;
  discountTiers: GroupDiscountTier[];
  hostReward: GroupHostRewardConfig;
  policy: GroupPromoPolicy;
  updatedAt: string | null;
}

export interface UpdateGroupOrderSettingsInput {
  isEnabled?: boolean;
  expiryMinutes?: number;
  limitParticipants?: number;
  discountTiers?: unknown[];
  hostReward?: unknown;
  policy?: unknown;
}

@Injectable()
export class GroupPromoConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getSettings(): Promise<GroupOrderSettings> {
    const cached = await this.redis.get<GroupOrderSettings>(GROUP_ORDER_CONFIG_KEY);
    // Cache có thể còn shape cũ ngay sau deploy — chuẩn hoá lại cho chắc.
    if (cached) return this.normalizeSettings(cached);

    const row = await this.prisma.groupOrderConfig.findUnique({
      where: { id: 'default' },
    });
    const settings = row
      ? this.fromRow(row)
      : this.normalizeSettings({ id: 'default' });
    await this.redis.set(GROUP_ORDER_CONFIG_KEY, settings, GROUP_ORDER_CONFIG_TTL);
    return settings;
  }

  /** Cấu hình khuyến mãi đang hiệu lực (khi feature tắt → không giảm, không thưởng). */
  async getLivePromoConfig(): Promise<GroupPromoConfig> {
    const s = await this.getSettings();
    if (!s.isEnabled) {
      return {
        tiers: [],
        hostReward: { ...s.hostReward, isEnabled: false },
        policy: s.policy,
      };
    }
    return { tiers: s.discountTiers, hostReward: s.hostReward, policy: s.policy };
  }

  /**
   * Nhóm có snapshot → dùng snapshot (admin sửa cấu hình không đổi ưu đãi đã hứa).
   * Nhóm tạo trước khi có snapshot → dùng cấu hình hiện hành.
   */
  async resolveForGroup(snapshot: Prisma.JsonValue | null | undefined): Promise<GroupPromoConfig> {
    if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
      const s = snapshot as Record<string, unknown>;
      return normalizePromoConfig({
        discountTiersJson: s.tiers,
        hostRewardJson: s.hostReward,
        policyJson: s.policy,
      });
    }
    return this.getLivePromoConfig();
  }

  async updateSettings(input: UpdateGroupOrderSettingsInput): Promise<GroupOrderSettings> {
    const data: Prisma.GroupOrderConfigUpdateInput = {};
    if (input.isEnabled !== undefined) data.isEnabled = input.isEnabled;
    if (input.expiryMinutes !== undefined) {
      data.expiryMinutes = Math.max(5, Math.floor(input.expiryMinutes));
    }
    if (input.limitParticipants !== undefined) {
      data.limitParticipants = Math.max(0, Math.floor(input.limitParticipants));
    }
    if (input.discountTiers !== undefined) {
      data.discountTiersJson = validateTiers(input.discountTiers) as unknown as Prisma.InputJsonValue;
    }
    if (input.hostReward !== undefined) {
      data.hostRewardJson = validateHostReward(input.hostReward) as unknown as Prisma.InputJsonValue;
    }
    if (input.policy !== undefined) {
      data.policyJson = validatePolicy(input.policy) as unknown as Prisma.InputJsonValue;
    }

    const row = await this.prisma.groupOrderConfig.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        isEnabled: (data.isEnabled as boolean | undefined) ?? true,
        expiryMinutes: (data.expiryMinutes as number | undefined) ?? 120,
        limitParticipants: (data.limitParticipants as number | undefined) ?? 0,
        discountTiersJson: data.discountTiersJson ?? [],
        hostRewardJson: data.hostRewardJson ?? {},
        policyJson: data.policyJson ?? {},
      },
      update: data,
    });

    await this.redis.del(GROUP_ORDER_CONFIG_KEY);
    return this.fromRow(row);
  }

  /** Bản công khai cho khách — chỉ bậc đang bật & còn hiệu lực, không lộ cấu hình nội bộ. */
  async getPublicSettings() {
    const s = await this.getSettings();
    const now = new Date();
    return {
      isEnabled: s.isEnabled,
      expiryMinutes: s.expiryMinutes,
      limitParticipants: s.limitParticipants,
      discountTiers: s.isEnabled
        ? s.discountTiers.filter((t) => t.isEnabled && isWithinWindow(t, now))
        : [],
      hostReward: {
        isEnabled: s.isEnabled && s.hostReward.isEnabled && isWithinWindow(s.hostReward, now),
        minParticipants: s.hostReward.minParticipants,
        minSubtotal: s.hostReward.minSubtotal,
        maxRetailPrice: s.hostReward.maxRetailPrice,
      },
    };
  }

  private fromRow(row: {
    id: string;
    isEnabled: boolean;
    expiryMinutes: number;
    limitParticipants: number | null;
    discountTiersJson: Prisma.JsonValue;
    hostRewardJson: Prisma.JsonValue;
    policyJson: Prisma.JsonValue;
    updatedAt: Date;
  }): GroupOrderSettings {
    const promo = normalizePromoConfig(row);
    return {
      id: row.id,
      isEnabled: row.isEnabled,
      expiryMinutes: row.expiryMinutes,
      limitParticipants: row.limitParticipants ?? 0,
      discountTiers: promo.tiers,
      hostReward: promo.hostReward,
      policy: promo.policy,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private normalizeSettings(raw: Partial<GroupOrderSettings> & { id?: string }): GroupOrderSettings {
    const promo = normalizePromoConfig({ discountTiersJson: raw.discountTiers ?? [] });
    return {
      id: raw.id ?? 'default',
      isEnabled: raw.isEnabled ?? true,
      expiryMinutes: raw.expiryMinutes ?? 120,
      limitParticipants: raw.limitParticipants ?? 0,
      discountTiers: promo.tiers,
      hostReward: normalizeHostReward(raw.hostReward),
      policy: normalizePolicy(raw.policy),
      updatedAt: raw.updatedAt ?? null,
    };
  }
}
