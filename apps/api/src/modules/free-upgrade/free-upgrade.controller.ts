import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { FreeUpgradeService } from './free-upgrade.service';

@Controller('free-upgrades')
export class FreeUpgradeController {
  constructor(private readonly svc: FreeUpgradeService) {}

  @Get('active')
  active() {
    return this.svc.publicView();
  }
}

