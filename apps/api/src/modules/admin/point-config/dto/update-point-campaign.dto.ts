import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdatePointCampaignDto {

@ApiPropertyOptional({ enum: ['none', 'daily', 'weekly'], default: 'none' })
  @IsOptional()
  @IsIn(['none', 'daily', 'weekly'])
  recurrence?: 'none' | 'daily' | 'weekly';

  @ApiPropertyOptional({ description: 'Thứ trong tuần khi weekly: 1 = Thứ 2 … 7 = Chủ nhật', type: [Number] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @ApiPropertyOptional({ description: 'Giờ bắt đầu trong ngày (giờ VN) "HH:mm"; null = cả ngày' })
  @IsOptional()
  @IsString()
  dailyStart?: string | null;

  @ApiPropertyOptional({ description: 'Giờ kết thúc trong ngày (giờ VN) "HH:mm"' })
  @IsOptional()
  @IsString()
  dailyEnd?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ description: 'Tối đa 20 (%)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(20)
  earnPercent?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional({ description: 'null = bỏ ngày kết thúc (chỉ với chiến dịch lặp lại)' })
  @IsOptional()
  @IsDateString()
  endAt?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
