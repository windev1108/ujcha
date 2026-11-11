import { Module, Global } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { FreeUpgradeController } from './free-upgrade.controller';
import { FreeUpgradeService } from './free-upgrade.service';

@Global()
@Module({
    imports: [PrismaModule],
    controllers: [FreeUpgradeController],
    providers: [FreeUpgradeService],
    exports: [FreeUpgradeService],
})
export class FreeUpgradeModule { }