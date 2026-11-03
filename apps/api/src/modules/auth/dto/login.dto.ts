import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { UserPhoneFields } from './_phone-fields';

export class LoginDto extends UserPhoneFields {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  password!: string;

  @ApiProperty({ description: 'Định danh thiết bị' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  deviceId!: string;
}
