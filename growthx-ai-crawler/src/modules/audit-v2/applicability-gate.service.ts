import { Injectable } from '@nestjs/common';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityResult, BusinessTypeV2 } from './audit-v2.types';

export interface CheckEvaluationContext {
  businessType: BusinessTypeV2;
  visiblePriceOnPage?: boolean;
  zeroIncomingAnchorsRenderedDom?: boolean;
}

@Injectable()
export class ApplicabilityGateService {
  constructor(private readonly rulesConfig: AuditRulesConfigService) {}

  evaluate(checkId: string, ctx: CheckEvaluationContext): ApplicabilityResult {
    const normalized = checkId.toUpperCase();
    const rule = this.rulesConfig.getCheckConfig(normalized);

    if (!rule) {
      return {
        checkId: normalized,
        status: 'APPLICABLE',
        severity: 'MEDIUM',
        evidenceTier: 'OBSERVED',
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
      severity: override?.severity ?? rule.default_severity,
      evidenceTier: override?.evidence_tier ?? rule.default_evidence_tier,
      ...(override?.title ? { titleOverride: override.title } : {}),
      ...(override?.why ? { whyOverride: override.why } : {}),
      ...(override?.action ? { actionOverride: override.action } : {}),
    };
  }
}
