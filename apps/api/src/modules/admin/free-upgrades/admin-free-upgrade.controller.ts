import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminJwtGuard } from '../auth/admin-jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  type FreeUpgradeInput,
  FreeUpgradeService,
} from '../../free-upgrade/free-upgrade.service';

@ApiTags('admin-free-upgrades')
@ApiBearerAuth('admin-access-token')
@UseGuards(AdminJwtGuard, RolesGuard)
@Roles(AdminRole.super_admin, AdminRole.staff)
@Controller('admin/free-upgrades')
export class AdminFreeUpgradeController {
  constructor(private readonly service: FreeUpgradeService) {}
  @Get() list() {
    return this.service.list();
  }
  @Post() create(@Body() body: FreeUpgradeInput) {
    return this.service.create(body);
  }
  @Patch(':id') update(
    @Param('id') id: string,
    @Body() body: Partial<FreeUpgradeInput>,
  ) {
    return this.service.update(id, body);
  }
  @Delete(':id') @HttpCode(204) remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
