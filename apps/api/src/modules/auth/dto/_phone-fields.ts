import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';
import { IsUserPhone } from '../../../helper/phone';

/** SĐT khách + quốc gia dùng để hiểu số nội địa (bắt đầu bằng 0). */
export class UserPhoneFields {
  @ApiProperty({
    example: '0912345678',
    description: 'Chấp nhận 0969…, 84969…, +84969… — server chuẩn hoá về E.164',
  })
  @IsUserPhone()
  phone!: string;

  @ApiPropertyOptional({ example: 'VN', description: 'Mã quốc gia ISO-2, mặc định VN' })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  countryCode?: string;
}
