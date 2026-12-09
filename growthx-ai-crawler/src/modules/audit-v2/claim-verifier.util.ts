import { AuditRulesConfigService } from './audit-rules-config.service';
import { EvidenceTier } from './audit-v2.types';

export interface EvidenceRef {
  url: string;
  selectorOrField: string;
  observedValue: string;
}

export interface ClaimVerificationInput {
  text: string;
  evidenceTier: EvidenceTier;
  evidenceRefs: EvidenceRef[];
  existingInternalLinks?: Set<string>;
  suggestedTargetUrl?: string;
}

export interface ClaimVerificationResult {
  valid: boolean;
  violations: string[];
}

export function verifyClaimAgainstCrawl(
  rulesConfig: AuditRulesConfigService,
  input: ClaimVerificationInput,
): ClaimVerificationResult {
  const violations: string[] = [];
  const lower = input.text.toLowerCase();

  for (const banned of rulesConfig.getConfig().banned_phrases) {
    if (lower.includes(banned.toLowerCase())) {
      violations.push(`Contains banned unsupported phrase: "${banned}"`);
    }
  }

  if (!input.evidenceRefs || input.evidenceRefs.length === 0) {
    violations.push('Recommendation is missing evidence_ref linking to observed crawl data.');
  }

  if (input.suggestedTargetUrl && input.existingInternalLinks?.has(input.suggestedTargetUrl)) {
    violations.push(
      `Suggested adding link to "${input.suggestedTargetUrl}", which already exists in the crawled link graph.`,
    );
  }

  if (input.evidenceTier === 'INFERRED' && /\b(confirmed|definitely|proves)\b/i.test(input.text)) {
    violations.push('Inferred finding uses overly certain wording ("confirmed/definitely/proves").');
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
