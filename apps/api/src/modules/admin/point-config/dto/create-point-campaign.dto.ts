import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

export class CreatePointCampaignDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ description: 'Tối đa 20 (%)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(20)
  earnPercent!: number;

  @ApiProperty()
  @IsDateString()
  startAt!: string;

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

  @ApiPropertyOptional({ description: 'Bắt buộc với chiến dịch một lần; lặp lại thì để trống = vô thời hạn' })
  @IsOptional()
  @IsDateString()
  endAt?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
