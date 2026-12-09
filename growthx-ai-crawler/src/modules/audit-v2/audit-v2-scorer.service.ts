import { Injectable } from '@nestjs/common';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { AuditSeverityV2, EvidenceTier } from './audit-v2.types';

export interface ScorableIssueV2 {
  checkId: string;
  category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE';
  severity: AuditSeverityV2;
  evidenceTier: EvidenceTier;
  affectedCount: number;
  status?: 'APPLICABLE' | 'NOT_APPLICABLE';
}

export interface AuditV2ScoreResult {
  score: number;
  label: string;
  totalPenalty: number;
  issueCapsApplied: number;
  categoryCapsApplied: number;
  categoryPenalties: Record<string, number>;
  issuePenalties: Array<{ checkId: string; rawPenalty: number; cappedPenalty: number; capped: boolean }>;
  criticalIssues: number;
}

@Injectable()
export class AuditV2ScorerService {
  constructor(private readonly rulesConfig: AuditRulesConfigService) {}

  scoreIssues(issues: ScorableIssueV2[]): AuditV2ScoreResult {
    const cfg = this.rulesConfig.getConfig().scoring;
    const issueCap = cfg.issue_cap_pct;
    const categoryCap = cfg.category_cap_pct;

    const categoryRaw: Record<string, number> = {};
    const issuePenalties: AuditV2ScoreResult['issuePenalties'] = [];
    let issueCapsApplied = 0;
    let criticalIssues = 0;

    for (const iss of issues) {
      if (iss.status === 'NOT_APPLICABLE') continue;
      if (iss.severity === 'CRITICAL' && iss.affectedCount > 0) {
        criticalIssues += 1;
      }
      const weight = cfg.severity_weights[iss.severity] ?? 0;
      const mult = cfg.evidence_tier_multipliers[iss.evidenceTier] ?? 0;
      const rawPenalty = weight * mult;
      const cappedPenalty = Math.min(rawPenalty, issueCap);
      if (rawPenalty > issueCap) issueCapsApplied += 1;

      issuePenalties.push({
        checkId: iss.checkId,
        rawPenalty,
        cappedPenalty,
        capped: rawPenalty > issueCap,
      });

      categoryRaw[iss.category] = (categoryRaw[iss.category] ?? 0) + cappedPenalty;
    }

    const categoryPenalties: Record<string, number> = {};
    let categoryCapsApplied = 0;
    let totalPenalty = 0;

    for (const [cat, raw] of Object.entries(categoryRaw)) {
      const capped = Math.min(raw, categoryCap);
      if (raw > categoryCap) categoryCapsApplied += 1;
      categoryPenalties[cat] = Math.round(capped * 10) / 10;
      totalPenalty += capped;
    }

    const score = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));
    const label = this.labelFor(score, criticalIssues);

    return {
      score,
      label,
      totalPenalty: Math.round(totalPenalty * 10) / 10,
      issueCapsApplied,
      categoryCapsApplied,
      categoryPenalties,
      issuePenalties,
      criticalIssues,
    };
  }

  labelFor(score: number, criticalIssues: number): string {
    const labels = this.rulesConfig.getConfig().scoring.labels;
    if (score >= (labels.excellent?.min_score ?? 90)) return labels.excellent.label;
    if (score >= (labels.healthy?.min_score ?? 80)) return labels.healthy.label;
    if (score >= (labels.fixable?.min_score ?? 65)) return labels.fixable.label;
    if (score >= (labels.attention?.min_score ?? 50)) return labels.attention.label;
    if (criticalIssues > 0) {
      return labels.critical?.label ?? 'D · Critical Fixes';
    }
    return labels.needs_major_work?.label ?? 'D · Major Improvements Needed';
  }
}
