import { SolutionCardV2 } from '../../../prompts/v1/schemas';
import { AuditRulesConfigService } from './audit-rules-config.service';

export interface LintResultV2 {
  valid: boolean;
  violations: string[];
}

export function lintSolutionCard(
  rulesConfig: AuditRulesConfigService,
  card: SolutionCardV2,
  otherCards: SolutionCardV2[] = [],
): LintResultV2 {
  const violations: string[] = [];

  if (!card || typeof card !== 'object') {
    return { valid: false, violations: ['Solution card must be a valid JSON object.'] };
  }
  if (!card.issue_id || !card.title) {
    violations.push('Missing issue_id or title.');
  }
  if (!card.how_to_fix?.summary || !Array.isArray(card.how_to_fix?.steps) || card.how_to_fix.steps.length === 0) {
    violations.push('how_to_fix must include summary and at least 1 step.');
  }
  if (!Array.isArray(card.how_to_verify) || card.how_to_verify.length === 0) {
    violations.push('how_to_verify must include at least 1 verification check.');
  }
  if (!Array.isArray(card.common_mistakes) || card.common_mistakes.length === 0) {
    violations.push('common_mistakes must include at least 1 item.');
  }
  if (!Array.isArray(card.evidence_refs) || card.evidence_refs.length === 0) {
    violations.push('evidence_refs must include at least 1 reference to observed crawl data.');
  }

  const fullText = JSON.stringify(card).toLowerCase();
  for (const phrase of rulesConfig.getConfig().banned_phrases) {
    if (fullText.includes(phrase.toLowerCase())) {
      violations.push(`Contains banned phrase: "${phrase}"`);
    }
  }

  if (card.evidence_tier === 'INFERRED') {
    const claimText = `${card.what_we_found} ${card.why_it_matters_for_you}`.toLowerCase();
    if (/\b(confirmed|definitely|proves)\b/.test(claimText)) {
      violations.push('Inferred card uses over-certain wording ("confirmed/definitely/proves").');
    }
  }

  const normalizedSummary = (card.how_to_fix?.summary ?? '').trim().toLowerCase();
  for (const other of otherCards) {
    if (other.issue_id === card.issue_id) continue;
    const otherSummary = (other.how_to_fix?.summary ?? '').trim().toLowerCase();
    if (normalizedSummary && otherSummary && normalizedSummary === otherSummary) {
      violations.push(`Duplicate how_to_fix.summary shared with ${other.issue_id}.`);
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
