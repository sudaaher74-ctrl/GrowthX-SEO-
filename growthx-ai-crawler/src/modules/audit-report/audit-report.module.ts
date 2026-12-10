import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { ContentIdeasModule } from '../content-ideas/content-ideas.module';
import { AuditV2Module } from '../audit-v2/audit-v2.module';
import { AuditReportController } from './audit-report.controller';
import { AuditReportService } from './audit-report.service';
import { IntegrationsModule } from '../integrations/integrations.module';

// IssueCountService and IssueGroupService come from the global IssuesModule.
@Module({
  imports: [DatabaseModule, AiSearchModule, ContentIdeasModule, AuditV2Module, IntegrationsModule],
  controllers: [AuditReportController],
  providers: [AuditReportService],
  exports: [AuditReportService],
})
export class AuditReportModule {}
