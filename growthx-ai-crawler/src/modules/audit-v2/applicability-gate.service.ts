import { Injectable } from '@nestjs/common';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityResult, AuditSeverityV2, BusinessTypeV2, EvidenceTier } from './audit-v2.types';

export interface CheckEvaluationContext {
  businessType: BusinessTypeV2;
  visiblePriceOnPage?: boolean;
  zeroIncomingAnchorsRenderedDom?: boolean;
  /** Original severity from the deterministic rule engine — preserved unless explicitly overridden by business context. */
  originalSeverity?: AuditSeverityV2 | string;
  /** Original evidence tier from the deterministic rule engine. */
  originalEvidenceTier?: EvidenceTier;
}

function normalizeSeverity(input?: string): AuditSeverityV2 {
  const upper = (input || '').toUpperCase();
  if (upper === 'CRITICAL' || upper === 'HIGH' || upper === 'MEDIUM' || upper === 'LOW' || upper === 'ADVISORY') {
    return upper;
  }
  return 'MEDIUM';
}

@Injectable()
export class ApplicabilityGateService {
  constructor(private readonly rulesConfig: AuditRulesConfigService) {}

  evaluate(checkId: string, ctx: CheckEvaluationContext): ApplicabilityResult {
    const normalized = checkId.toUpperCase();
    const rule = this.rulesConfig.getCheckConfig(normalized);

    if (!rule) {
      // Preserve the rule engine's authoritative severity instead of silently rewriting CRITICAL/HIGH to MEDIUM.
      return {
        checkId: normalized,
        status: 'APPLICABLE',
        severity: normalizeSeverity(ctx.originalSeverity),
        evidenceTier: ctx.originalEvidenceTier ?? 'OBSERVED',
      };
    }

    if (!rule.applies_to.includes(ctx.businessType)) {
      return {
        checkId: normalized,
        status: 'NOT_APPLICABLE',
        severity: rule.default_severity,
        evidenceTier: rule.default_evidence_tier,
        notApplicableReason:
          rule.not_applicable_reason ?? `Check ${normalized} does not apply to business type ${ctx.businessType}.`,
      };
    }

    const typeConditions = [
      ...(rule.conditions?.[ctx.businessType] ?? []),
      ...(rule.conditions?.all ?? []),
    ];

    for (const cond of typeConditions) {
      if (cond === 'visible_price_on_page' && !ctx.visiblePriceOnPage) {
        return {
          checkId: normalized,
          status: 'NOT_APPLICABLE',
          severity: rule.default_severity,
          evidenceTier: rule.default_evidence_tier,
          notApplicableReason:
            rule.not_applicable_reason ?? 'No visible price detected on this page.',
        };
      }
      if (cond === 'zero_incoming_anchors_rendered_dom' && ctx.zeroIncomingAnchorsRenderedDom === false) {
        return {
          checkId: normalized,
          status: 'NOT_APPLICABLE',
          severity: rule.default_severity,
          evidenceTier: rule.default_evidence_tier,
          notApplicableReason: 'Page has incoming internal anchor links in the rendered DOM.',
        };
      }
    }

    const override = rule.by_business_type?.[ctx.businessType];
    return {
      checkId: normalized,
      status: 'APPLICABLE',
      severity: override?.severity ?? (ctx.originalSeverity ? normalizeSeverity(ctx.originalSeverity) : rule.default_severity),
      evidenceTier: override?.evidence_tier ?? ctx.originalEvidenceTier ?? rule.default_evidence_tier,
      ...(override?.title ? { titleOverride: override.title } : {}),
      ...(override?.why ? { whyOverride: override.why } : {}),
      ...(override?.action ? { actionOverride: override.action } : {}),
    };
  }
}
