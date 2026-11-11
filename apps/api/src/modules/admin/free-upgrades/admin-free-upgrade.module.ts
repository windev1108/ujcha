import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AdminFreeUpgradeController } from './admin-free-upgrade.controller';
import { FreeUpgradeService } from '../../free-upgrade/free-upgrade.service';

@Module({
  imports: [PrismaModule],
  controllers: [AdminFreeUpgradeController],
  providers: [FreeUpgradeService],
  exports: [FreeUpgradeService],
})
export class AdminFreeUpgradeModule {}
