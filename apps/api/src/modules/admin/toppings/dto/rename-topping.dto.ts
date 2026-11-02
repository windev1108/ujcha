// src/modules/admin/toppings/dto/rename-topping.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RenameToppingDto {
  @ApiProperty({ example: 'Tran chau', description: 'Tên topping hiện tại' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ example: 'Trân châu đen', description: 'Tên mới' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newName!: string;
}
