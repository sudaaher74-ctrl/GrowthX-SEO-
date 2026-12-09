import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import {
  AuditSeverityV2,
  BusinessTypeV2,
  EvidenceTier,
  PageTypeV2,
  PlatformTypeV2,
} from './audit-v2.types';

export interface AuditRulesCheckConfig {
  applies_to: BusinessTypeV2[];
  conditions?: Record<string, string[]>;
  default_severity: AuditSeverityV2;
  default_evidence_tier: EvidenceTier;
  not_applicable_reason?: string;
  by_business_type?: Partial<
    Record<
      BusinessTypeV2,
      {
        severity: AuditSeverityV2;
        evidence_tier: EvidenceTier;
        title?: string;
        why?: string;
        action?: string;
      }
    >
  >;
}

export interface AuditRulesConfig {
  version: string;
  feature_flag: {
    env_var: string;
    default_enabled: boolean;
  };
  business_types: Record<BusinessTypeV2, { label: string; signals: string[] }>;
  platforms: Record<PlatformTypeV2, { label: string; signatures: string[] }>;
  page_types: Record<
    PageTypeV2,
    { min_words: number; title_length: [number, number]; meta_description_length: [number, number] }
  >;
  scoring: {
    issue_cap_pct: number;
    category_cap_pct: number;
    severity_weights: Record<AuditSeverityV2, number>;
    evidence_tier_multipliers: Record<EvidenceTier, number>;
    labels: Record<string, any>;
  };
  banned_phrases: string[];
  checks: Record<string, AuditRulesCheckConfig>;
}

export function resolveAuditRulesPath(): string {
  const candidates = [
    process.env.AUDIT_RULES_PATH,
    path.resolve(process.cwd(), 'config/audit_rules.yaml'),
    path.resolve(process.cwd(), '../config/audit_rules.yaml'),
    path.resolve(__dirname, '../../../../config/audit_rules.yaml'),
    path.resolve(__dirname, '../../../../../config/audit_rules.yaml'),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not locate config/audit_rules.yaml (checked: ${candidates.join(', ')})`);
}

@Injectable()
export class AuditRulesConfigService {
  private readonly logger = new Logger(AuditRulesConfigService.name);
  private cachedConfig: AuditRulesConfig | null = null;

  isAuditV2Enabled(): boolean {
    const raw = (process.env.AUDIT_V2 ?? '').trim().toLowerCase();
    if (raw === 'true' || raw === '1' || raw === 'yes') return true;
    if (raw === 'false' || raw === '0' || raw === 'no') return false;
    return this.getConfig().feature_flag?.default_enabled ?? false;
  }

  getConfig(): AuditRulesConfig {
    if (this.cachedConfig) return this.cachedConfig;
    const filePath = resolveAuditRulesPath();
    const rawText = fs.readFileSync(filePath, 'utf-8');
    const parsed = yaml.load(rawText) as AuditRulesConfig;
    if (!parsed || !parsed.checks || !parsed.business_types || !parsed.page_types) {
      throw new Error(`Invalid config/audit_rules.yaml at ${filePath}`);
    }
    this.cachedConfig = parsed;
    this.logger.log(`Loaded Audit V2 rules v${parsed.version} from ${filePath}`);
    return parsed;
  }

  getCheckConfig(checkId: string): AuditRulesCheckConfig | null {
    return this.getConfig().checks[checkId.toUpperCase()] ?? null;
  }
}
