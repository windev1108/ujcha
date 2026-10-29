import { Global, Module } from '@nestjs/common';
import { GroupPromoConfigService } from './group-promo-config.service';

/** Global: cấu hình khuyến mãi nhóm được group-order và admin dùng chung. */
@Global()
@Module({
  providers: [GroupPromoConfigService],
  exports: [GroupPromoConfigService],
})
export class GroupPromoModule {}
