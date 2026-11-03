import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { UserPhoneFields } from './_phone-fields';

export class SendOtpDto extends UserPhoneFields {
  @ApiPropertyOptional({ enum: ['register', 'reset'], description: 'Mục đích gửi OTP' })
  @IsOptional()
  @IsString()
  @IsIn(['register', 'reset'])
  purpose?: 'register' | 'reset';
}
