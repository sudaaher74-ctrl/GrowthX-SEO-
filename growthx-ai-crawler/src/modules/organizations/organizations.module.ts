import { Module, forwardRef } from '@nestjs/common';
import { OrganizationsService } from './organizations.service';
import { OrganizationsController } from './organizations.controller';
import { DatabaseModule } from '../../database/database.module';
import { OrgContextService } from './org-context.service';
import { SubscriptionQuotaService } from './subscription-quota.service';
import { TokensModule } from '../tokens/tokens.module';

@Module({
  imports: [DatabaseModule, forwardRef(() => TokensModule)],
  providers: [OrganizationsService, OrgContextService, SubscriptionQuotaService],
  controllers: [OrganizationsController],
  exports: [OrganizationsService, OrgContextService, SubscriptionQuotaService],
})
export class OrganizationsModule {}
