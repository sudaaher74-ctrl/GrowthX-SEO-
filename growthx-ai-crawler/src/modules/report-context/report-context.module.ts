import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { UnifiedReportContextService } from './unified-report-context.service';
import { BusinessBrainService } from './business-brain.service';
import { BusinessProfileController } from './business-profile.controller';

@Global()
@Module({
  imports: [DatabaseModule, AiSearchModule],
  controllers: [BusinessProfileController],
  providers: [UnifiedReportContextService, BusinessBrainService],
  exports: [UnifiedReportContextService, BusinessBrainService],
})
export class ReportContextModule {}
