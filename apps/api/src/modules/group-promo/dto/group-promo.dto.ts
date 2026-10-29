import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Kiểm tra kiểu ở đây; ràng buộc nghiệp vụ (xung đột, trần…) nằm ở group-promo.config.ts. */
export class GroupDiscountTierDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string | null;

  @IsInt()
  minParticipants: number;

  @IsOptional()
  @IsInt()
  minSubtotal?: number;

  @IsOptional()
  @IsIn(['percent', 'fixed'])
  discountType?: 'percent' | 'fixed';

  @IsOptional()
  @IsNumber()
  discountValue?: number;

  /** Trường cũ — vẫn nhận để client cũ không bị lỗi. */
  @IsOptional()
  @IsNumber()
  discountPercent?: number;

  @IsOptional()
  @IsInt()
  maxDiscountAmount?: number;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsString()
  startsAt?: string | null;

  @IsOptional()
  @IsString()
  endsAt?: string | null;
}

export class GroupHostRewardConfigDto {
  @IsBoolean()
  isEnabled: boolean;

  @IsInt()
  minParticipants: number;

  @IsInt()
  minSubtotal: number;

  @IsInt()
  maxRetailPrice: number;

  @IsArray()
  @IsUUID('all', { each: true })
  eligibleProductIds: string[];

  @IsArray()
  @IsUUID('all', { each: true })
  eligibleCategoryIds: string[];

  @IsInt()
  maxRewardsPerHostPer30Days: number;

  @IsOptional()
  @IsString()
  startsAt?: string | null;

  @IsOptional()
  @IsString()
  endsAt?: string | null;
}

export class GroupPromoPolicyDto {
  @IsInt()
  minParticipantSubtotal: number;

  @IsInt()
  maxDiscountAmount: number;

  @IsNumber()
  maxDiscountPercent: number;
}

export class UpdateGroupOrderSettingsDto {
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(7 * 24 * 60)
  expiryMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200)
  limitParticipants?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GroupDiscountTierDto)
  discountTiers?: GroupDiscountTierDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupHostRewardConfigDto)
  hostReward?: GroupHostRewardConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupPromoPolicyDto)
  policy?: GroupPromoPolicyDto;
}
