// src/modules/admin/toppings/admin-topping.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminRole } from '@prisma/client';
import { AdminJwtGuard } from '../auth/admin-jwt.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminToppingService } from './admin-topping.service';
import { SetToppingOutOfStockDto } from '../../topping/dto/set-topping-out-of-stock.dto';
import { SetToppingRecipeDto } from './dto/set-topping-recipe.dto';
import { RenameToppingDto } from './dto/rename-topping.dto';
import { DeleteToppingDto } from './dto/delete-topping.dto';
import { SetToppingImageDto } from './dto/set-topping-image.dto';

@ApiTags('admin-toppings')
@ApiBearerAuth('admin-access-token')
@UseGuards(AdminJwtGuard, RolesGuard)
@Roles(AdminRole.super_admin, AdminRole.staff)
@Controller('admin/toppings')
export class AdminToppingController {
  constructor(private readonly service: AdminToppingService) {}

  @Get()
  @ApiOperation({
    summary:
      'Danh sách tên topping duy nhất (gom từ mọi sản phẩm) + trạng thái hết hàng global',
  })
  list() {
    return this.service.listDistinctToppings();
  }

  @Post('out-of-stock')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Đánh dấu / bỏ đánh dấu 1 tên topping hết hàng toàn shop',
  })
  setOutOfStock(@Body() dto: SetToppingOutOfStockDto) {
    return this.service.setOutOfStock(dto);
  }

  @Put('recipe')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cấu hình định lượng nguyên liệu global cho 1 tên topping',
  })
  setRecipe(@Body() dto: SetToppingRecipeDto) {
    return this.service.setRecipe(dto);
  }

  @Patch('rename')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Đổi tên 1 topping toàn shop — cập nhật mọi sản phẩm có topping trùng tên, kèm định lượng & trạng thái hết hàng',
  })
  rename(@Body() dto: RenameToppingDto) {
    return this.service.rename(dto);
  }

  @Patch('image')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Gán / gỡ ảnh cho 1 topping toàn shop — cập nhật mọi sản phẩm có topping trùng tên',
  })
  setImage(@Body() dto: SetToppingImageDto) {
    return this.service.setImage(dto);
  }

  @Delete()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Xoá 1 topping toàn shop — gỡ khỏi mọi sản phẩm có topping trùng tên, kèm định lượng & trạng thái hết hàng',
  })
  remove(@Body() dto: DeleteToppingDto) {
    return this.service.remove(dto);
  }
}
