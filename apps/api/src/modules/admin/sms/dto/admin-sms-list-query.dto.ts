import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';

export const SMS_STATUSES = [
  'mock',
  'queued',
  'sent',
  'delivered',
  'failed',
] as const;
export type SmsStatusFilter = (typeof SMS_STATUSES)[number];
export class AdminSmsListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsIn(SMS_STATUSES)
  status?: SmsStatusFilter;
}
