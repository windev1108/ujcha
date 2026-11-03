import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UserPhoneFields } from './_phone-fields';

export class RegisterDto extends UserPhoneFields {
  @ApiProperty({ example: 'Nguyễn Văn A' })
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  name!: string;

  @ApiProperty({ minLength: 6, maxLength: 64 })
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  password!: string;

  @ApiProperty({ example: '123456', description: 'Mã OTP 6 chữ số' })
  @IsString()
  @MinLength(6)
  @MaxLength(6)
  code!: string;

  @ApiProperty({ description: 'Định danh thiết bị' })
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
