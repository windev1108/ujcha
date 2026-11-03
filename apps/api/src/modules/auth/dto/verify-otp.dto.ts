import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UserPhoneFields } from './_phone-fields';

export class VerifyOtpDto extends UserPhoneFields {
  @ApiProperty({ example: '123456', description: 'Mã OTP' })
  @IsString()
  @MinLength(4)
  @MaxLength(8)
  code!: string;

  @ApiProperty({ description: 'Định danh thiết bị (client tự sinh, ổn định)' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  deviceId!: string;

  @ApiPropertyOptional({ example: '84912345678', description: 'SĐT người giới thiệu (từ link ?ref=)' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  refPhone?: string;
}
