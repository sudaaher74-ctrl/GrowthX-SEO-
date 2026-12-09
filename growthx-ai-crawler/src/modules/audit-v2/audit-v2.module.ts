import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { BusinessClassifierService } from './business-classifier.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { AuditV2ChecksService } from './audit-v2-checks.service';
import { GeminiCardPipelineService } from './gemini-card-pipeline.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import { AuditV2Phase6Service } from './audit-v2-phase6.service';
import { ReportQualityGateService } from './report-quality-gate.service';
import { AuditSnapshotService } from './audit-snapshot.service';
import { RootCauseGrouperService } from './root-cause-grouper.service';
import { UnifiedHealthScorerService } from './unified-health-scorer.service';
import { RecommendationBuilderService } from './recommendation-builder.service';
import { IssueWorkflowService } from './issue-workflow.service';
import { AuditV2Controller } from './audit-v2.controller';

@Module({
  imports: [IntegrationsModule],
  controllers: [AuditV2Controller],
  providers: [
    AuditRulesConfigService,
    BusinessClassifierService,
    ApplicabilityGateService,
    AuditV2ScorerService,
    AuditV2ChecksService,
    GeminiCardPipelineService,
    AuditV2ReportService,
    AuditV2Phase6Service,
    ReportQualityGateService,
    AuditSnapshotService,
    RootCauseGrouperService,
    UnifiedHealthScorerService,
    RecommendationBuilderService,
    IssueWorkflowService,
  ],
  exports: [
    AuditRulesConfigService,
    BusinessClassifierService,
    ApplicabilityGateService,
    AuditV2ScorerService,
    AuditV2ChecksService,
    GeminiCardPipelineService,
    AuditV2ReportService,
    AuditV2Phase6Service,
    ReportQualityGateService,
    AuditSnapshotService,
    RootCauseGrouperService,
    UnifiedHealthScorerService,
    RecommendationBuilderService,
    IssueWorkflowService,
  ],
})
export class AuditV2Module {}
