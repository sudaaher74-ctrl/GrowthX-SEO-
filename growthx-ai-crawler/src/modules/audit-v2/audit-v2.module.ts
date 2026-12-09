import { Module } from '@nestjs/common';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { BusinessClassifierService } from './business-classifier.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { AuditV2ChecksService } from './audit-v2-checks.service';
import { GeminiCardPipelineService } from './gemini-card-pipeline.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import { AuditV2Phase6Service } from './audit-v2-phase6.service';
import { AuditV2Controller } from './audit-v2.controller';

@Module({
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
  ],
})
export class AuditV2Module {}
