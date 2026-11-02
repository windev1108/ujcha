// src/modules/admin/toppings/dto/delete-topping.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class DeleteToppingDto {
  @ApiProperty({ example: 'Trân châu', description: 'Tên topping cần xoá khỏi mọi sản phẩm' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;
}
