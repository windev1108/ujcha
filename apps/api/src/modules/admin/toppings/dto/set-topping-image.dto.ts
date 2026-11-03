// src/modules/admin/toppings/dto/set-topping-image.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class SetToppingImageDto {
  @ApiProperty({ example: 'Trân châu', description: 'Tên topping' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ example: 'https://res.cloudinary.com/.../tran-chau.jpg', nullable: true, description: 'null = gỡ ảnh' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2000)
  imageUrl!: string | null;
}
