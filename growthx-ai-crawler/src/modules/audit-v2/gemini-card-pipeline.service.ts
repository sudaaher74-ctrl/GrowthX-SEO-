import { Injectable, Logger, Optional } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { sanitizeUntrustedObject, wrapUntrustedContent } from '../security/ai-sanitizer.util';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { BusinessTypeV2, PlatformTypeV2 } from './audit-v2.types';
import { AuditV2Finding } from './audit-v2-checks.service';
import { getPlaybookForCheck } from './playbook-library';
import { lintSolutionCard } from './solution-card-lint';
import {
  EXECUTIVE_ROADMAP_RESPONSE_SCHEMA,
  ExecutiveRoadmapV2,
  SOLUTION_CARD_RESPONSE_SCHEMA,
  SolutionCardV2,
  VERIFIER_RESPONSE_SCHEMA,
  VerifierResultV2,
} from './prompts-v1.schemas';

export interface GroupedIssueInputV2 {
  checkId: string;
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY';
  evidenceTier: 'OBSERVED' | 'INFERRED' | 'ADVISORY';
  affectedCount: number;
  affectedUrls: string[];
  evidence: string;
  evidenceRefs: AuditV2Finding['evidenceRefs'];
}

export interface SiteFactsV2 {
  domain: string;
  brand: string;
  industry: string;
  businessType: BusinessTypeV2;
  platform: PlatformTypeV2;
  products: string[];
  certifications: string[];
  existingLinksSample: string[];
  /** Tenant isolation scope — required for SolutionCardCache partitioning and AI billing attribution. */
  organizationId?: string;
  projectId?: string;
  crawlJobId?: string | null;
  /** Detected site features so AI never recommends building features already present. */
  existingFeatures?: {
    hasProductsNav?: boolean;
    hasRequestQuote?: boolean;
    hasCart?: boolean;
    hasWhatsApp?: boolean;
    hasBlogNav?: boolean;
  };
  currency?: string;
}

function resolvePromptFile(name: string): string {
  const candidates = [
    path.resolve(process.cwd(), 'prompts/v1', name),
    path.resolve(process.cwd(), 'growthx-ai-crawler/prompts/v1', name),
    path.resolve(__dirname, '../../../prompts/v1', name),
    path.resolve(__dirname, '../../../../prompts/v1', name),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf-8');
  }
  throw new Error(`Missing prompt file prompts/v1/${name}`);
}

@Injectable()
export class GeminiCardPipelineService {
  private readonly logger = new Logger(GeminiCardPipelineService.name);
  private readonly maxRetries = 2;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rulesConfig: AuditRulesConfigService,
    @Optional() private readonly router?: MultiAiRouterService,
  ) {}

  buildDeterministicFallbackCard(
    issue: GroupedIssueInputV2,
    siteFacts: SiteFactsV2,
  ): SolutionCardV2 {
    const pb = getPlaybookForCheck(issue.checkId, siteFacts.businessType, siteFacts.platform);
    const urlsSample = issue.affectedUrls.slice(0, 3);
    const refs =
      issue.evidenceRefs.length > 0
        ? issue.evidenceRefs
        : [{ url: urlsSample[0] || `https://${siteFacts.domain}/`, selectorOrField: issue.checkId, observedValue: issue.evidence }];

    const whatWeFound =
      issue.evidenceTier === 'INFERRED'
        ? `Observed signals across ${issue.affectedCount} URL(s) suggest ${issue.title.toLowerCase()} (${issue.evidence}).`
        : `${issue.affectedCount} URL(s) on ${siteFacts.domain} show: ${issue.title} (${issue.evidence}).`;

    return {
      issue_id: issue.checkId,
      title: issue.title,
      severity: issue.severity,
      evidence_tier: issue.evidenceTier,
      affected_count: issue.affectedCount,
      affected_urls_sample: urlsSample,
      what_we_found: whatWeFound,
      why_it_matters_for_you: pb?.whyItMatters ?? `Resolving ${issue.title} improves crawl clarity for ${siteFacts.businessType} visitors.`,
      business_impact: `Affects ${issue.affectedCount} page(s) for ${siteFacts.brand || siteFacts.domain}.`,
      how_to_fix: {
        summary: pb?.summary ?? `Address ${issue.title} on the affected template.`,
        steps: pb?.steps ?? [
          { n: 1, action: `Inspect the affected template for ${issue.checkId}.`, owner: 'developer', time: '20m' },
          { n: 2, action: `Apply and verify the fix on ${urlsSample[0] || siteFacts.domain}.`, owner: 'owner', time: '10m' },
        ],
        by_platform: pb?.byPlatform ?? {
          nextjs: 'Update the corresponding Next.js route/layout component.',
          wordpress: 'Update the active theme template or SEO plugin configuration.',
          shopify: 'Update the corresponding Liquid section/template in your Shopify theme.',
          generic: 'Update the HTML template serving the affected URLs.',
        },
        ready_to_use: pb?.readyToUse ?? {
          type: 'copy',
          content: `Verify and fix ${issue.checkId} on: ${urlsSample.join(', ') || siteFacts.domain}`,
        },
      },
      how_to_verify: pb?.howToVerify ?? ['Re-crawl the affected URLs and confirm 0 open findings remain.'],
      common_mistakes: pb?.commonMistakes ?? ['Applying a generic fix without checking the live rendered HTML.'],
      effort: pb?.effort ?? 'medium',
      impact: pb?.impact ?? (issue.severity === 'CRITICAL' || issue.severity === 'HIGH' ? 'high' : 'medium'),
      expected_result: `Removes the ${issue.checkId} finding across ${issue.affectedCount} URL(s).`,
      evidence_refs: refs,
    };
  }

  private tenantScopeFor(siteFacts: SiteFactsV2): string | null {
    if (siteFacts.organizationId && siteFacts.projectId) {
      return `${siteFacts.organizationId}:${siteFacts.projectId}`;
    }
    if (siteFacts.projectId) {
      return `project:${siteFacts.projectId}`;
    }
    if (siteFacts.domain) {
      return `domain:${siteFacts.domain.toLowerCase()}`;
    }
    return null;
  }

  async generateCard(
    issue: GroupedIssueInputV2,
    siteFacts: SiteFactsV2,
    priorCards: SolutionCardV2[] = [],
  ): Promise<{ card: SolutionCardV2; source: 'cache' | 'gemini_verified' | 'playbook_fallback'; attempts: number }> {
    const rulesVersion = this.rulesConfig.getConfig().version;
    const cacheModel = (this.prisma as any).solutionCardCache;
    const tenantScope = this.tenantScopeFor(siteFacts);

    // Strictly tenant-scoped cache lookup — never read cross-tenant cached cards.
    if (tenantScope && typeof cacheModel?.findUnique === 'function') {
      try {
        const cached = await cacheModel.findUnique({
          where: {
            tenantScope_checkId_platform_businessType_rulesVersion: {
              tenantScope,
              checkId: issue.checkId,
              platform: siteFacts.platform,
              businessType: siteFacts.businessType,
              rulesVersion,
            },
          },
        });
        if (cached?.cardJson && (!siteFacts.projectId || !cached.projectId || cached.projectId === siteFacts.projectId)) {
          const hydrated: SolutionCardV2 = {
            ...(cached.cardJson as SolutionCardV2),
            affected_count: issue.affectedCount,
            affected_urls_sample: issue.affectedUrls.slice(0, 3),
            evidence_refs: issue.evidenceRefs,
          };
          const lint = lintSolutionCard(this.rulesConfig, hydrated, priorCards);
          if (lint.valid) {
            return { card: hydrated, source: 'cache', attempts: 0 };
          }
        }
      } catch {
        // Cache lookup failure is non-fatal
      }
    }

    if (!this.router) {
      return { card: this.buildDeterministicFallbackCard(issue, siteFacts), source: 'playbook_fallback', attempts: 0 };
    }

    const cardSystem = resolvePromptFile('solution-card.system.txt');
    const verifierSystem = resolvePromptFile('verifier.system.txt');
    const playbook = getPlaybookForCheck(issue.checkId, siteFacts.businessType, siteFacts.platform);
    const safeSiteFacts = sanitizeUntrustedObject(siteFacts);
    const safeEvidence = sanitizeUntrustedObject(issue.evidence);
    const safeRefs = sanitizeUntrustedObject(issue.evidenceRefs);

    let feedbackViolations: string[] = [];
    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      try {
        const cardPayload = JSON.stringify({
          business_type: safeSiteFacts.businessType,
          industry: safeSiteFacts.industry,
          platform: safeSiteFacts.platform,
          existing_features: safeSiteFacts.existingFeatures ?? {},
          issue: {
            check_id: issue.checkId,
            severity: issue.severity,
            tier: issue.evidenceTier,
            affected_count: issue.affectedCount,
            affected_urls: issue.affectedUrls.slice(0, 5),
            evidence: safeEvidence,
            evidence_refs: safeRefs,
          },
          playbook_skeleton: playbook,
          site_facts: safeSiteFacts,
          ...(feedbackViolations.length > 0 ? { fix_these_violations_from_previous_attempt: feedbackViolations } : {}),
        });
        const cardPrompt = wrapUntrustedContent(cardPayload, 'CRAWL_EVIDENCE_AND_SITE_FACTS');

        const completion = await this.router.generate({
          task: AiTask.FAST,
          systemInstruction: cardSystem,
          prompt: cardPrompt,
          jsonSchema: SOLUTION_CARD_RESPONSE_SCHEMA as any,
          maxTokens: 2000,
          organizationId: siteFacts.organizationId,
          projectId: siteFacts.projectId,
          idempotencyKey: siteFacts.crawlJobId
            ? `audit-card:${siteFacts.crawlJobId}:${issue.checkId}:gen:${attempt}`
            : undefined,
        });

        const candidate = extractAndParseJson<SolutionCardV2>(completion.text);
        if (!candidate) {
          feedbackViolations = ['Output was not valid JSON matching the SolutionCard schema.'];
          continue;
        }
        candidate.issue_id = issue.checkId;
        if (!candidate.evidence_refs?.length) candidate.evidence_refs = issue.evidenceRefs;

        const lint = lintSolutionCard(this.rulesConfig, candidate, priorCards);
        if (!lint.valid) {
          feedbackViolations = lint.violations;
          continue;
        }

        // Separate Verifier Gemini call (with fenced untrusted data)
        const verifierPayload = JSON.stringify({
          business_profile: { business_type: safeSiteFacts.businessType, platform: safeSiteFacts.platform },
          site_facts: safeSiteFacts,
          evidence: safeEvidence,
          evidence_refs: safeRefs,
          solution_card: sanitizeUntrustedObject(candidate),
        });
        const verifierCompletion = await this.router.generate({
          task: AiTask.FAST,
          systemInstruction: verifierSystem,
          prompt: wrapUntrustedContent(verifierPayload, 'SOLUTION_CARD_VERIFICATION'),
          jsonSchema: VERIFIER_RESPONSE_SCHEMA as any,
          maxTokens: 800,
          organizationId: siteFacts.organizationId,
          projectId: siteFacts.projectId,
          idempotencyKey: siteFacts.crawlJobId
            ? `audit-card:${siteFacts.crawlJobId}:${issue.checkId}:verify:${attempt}`
            : undefined,
        });
        const verification = extractAndParseJson<VerifierResultV2>(verifierCompletion.text);
        if (verification && verification.pass) {
          if (tenantScope && typeof cacheModel?.upsert === 'function') {
            await cacheModel
              .upsert({
                where: {
                  tenantScope_checkId_platform_businessType_rulesVersion: {
                    tenantScope,
                    checkId: issue.checkId,
                    platform: siteFacts.platform,
                    businessType: siteFacts.businessType,
                    rulesVersion,
                  },
                },
                create: {
                  tenantScope,
                  organizationId: siteFacts.organizationId ?? null,
                  projectId: siteFacts.projectId ?? null,
                  domain: siteFacts.domain,
                  checkId: issue.checkId,
                  platform: siteFacts.platform,
                  businessType: siteFacts.businessType,
                  rulesVersion,
                  cardJson: candidate as any,
                },
                update: {
                  domain: siteFacts.domain,
                  cardJson: candidate as any,
                },
              })
              .catch(() => {});
          }
          return { card: candidate, source: 'gemini_verified', attempts: attempt };
        }

        feedbackViolations = (verification?.violations ?? []).map((v) => `${v.rule}: ${v.reason}`);
        if (feedbackViolations.length === 0) {
          feedbackViolations = ['Verifier did not return pass=true.'];
        }
      } catch (err) {
        this.logger.warn(`Card generation attempt ${attempt} failed for ${issue.checkId}: ${(err as Error).message}`);
        feedbackViolations = [`Generation error: ${(err as Error).message}`];
      }
    }

    return {
      card: this.buildDeterministicFallbackCard(issue, siteFacts),
      source: 'playbook_fallback',
      attempts: this.maxRetries + 1,
    };
  }

  async generateAllCardsAndRoadmap(
    issues: GroupedIssueInputV2[],
    siteFacts: SiteFactsV2,
    scoreSummary: { score: number; label: string },
  ): Promise<{
    cards: SolutionCardV2[];
    roadmap: ExecutiveRoadmapV2;
  }> {
    // Generate in parallel, then run deterministic cross-card deduplication check
    // so two cards never ship identical boilerplate steps.
    const results = await Promise.all(
      issues.map((issue) => this.generateCard(issue, siteFacts, [])),
    );
    const cards: SolutionCardV2[] = [];
    for (let i = 0; i < results.length; i++) {
      let card = results[i].card;
      const crossLint = lintSolutionCard(this.rulesConfig, card, cards);
      if (!crossLint.valid) {
        card = this.buildDeterministicFallbackCard(issues[i], siteFacts);
      }
      cards.push(card);
    }

    const fallbackRoadmap = this.buildDeterministicRoadmap(cards, scoreSummary);
    if (!this.router || cards.length === 0) {
      return { cards, roadmap: fallbackRoadmap };
    }

    try {
      const system = resolvePromptFile('executive-roadmap.system.txt');
      const roadmapPayload = JSON.stringify({
        score_summary: scoreSummary,
        business_type: siteFacts.businessType,
        platform: siteFacts.platform,
        cards: cards.map((c) => ({
          issue_id: c.issue_id,
          title: c.title,
          severity: c.severity,
          effort: c.effort,
          impact: c.impact,
          owner: c.how_to_fix.steps[0]?.owner ?? 'developer',
        })),
      });
      const completion = await this.router.generate({
        task: AiTask.REASONING,
        systemInstruction: system,
        prompt: wrapUntrustedContent(roadmapPayload, 'AUDIT_CARDS_AND_SCORE_SUMMARY'),
        jsonSchema: EXECUTIVE_ROADMAP_RESPONSE_SCHEMA as any,
        maxTokens: 1500,
        organizationId: siteFacts.organizationId,
        projectId: siteFacts.projectId,
        idempotencyKey: siteFacts.crawlJobId ? `audit-roadmap:${siteFacts.crawlJobId}` : undefined,
      });
      const parsed = extractAndParseJson<ExecutiveRoadmapV2>(completion.text);
      const banned = this.rulesConfig.getConfig().banned_phrases ?? [];
      const rawText = JSON.stringify(parsed ?? '').toLowerCase();
      const hasBanned = banned.some((phrase) => rawText.includes(phrase.toLowerCase()));
      const validIds = new Set(cards.map((c) => c.issue_id));
      const allRoadmapItems = [
        ...(parsed?.roadmap?.this_week ?? []),
        ...(parsed?.roadmap?.this_month ?? []),
        ...(parsed?.roadmap?.next_90_days ?? []),
      ];
      const allRefsValid = allRoadmapItems.every((item) => validIds.has(item.issue_id));
      if (parsed?.executive_summary && parsed?.roadmap && !hasBanned && allRefsValid) {
        return { cards, roadmap: parsed };
      }
    } catch (err) {
      this.logger.warn(`Executive roadmap generation fell back to deterministic plan: ${(err as Error).message}`);
    }

    return { cards, roadmap: fallbackRoadmap };
  }

  private buildDeterministicRoadmap(
    cards: SolutionCardV2[],
    scoreSummary: { score: number; label: string },
  ): ExecutiveRoadmapV2 {
    const impactScore = { high: 3, medium: 2, low: 1 };
    const effortScore = { low: 1, medium: 2, high: 3 };
    const sorted = [...cards].sort(
      (a, b) =>
        impactScore[b.impact] / effortScore[b.effort] -
        impactScore[a.impact] / effortScore[a.effort],
    );

    const toItem = (c: SolutionCardV2) => ({
      issue_id: c.issue_id,
      title: c.title,
      owner: c.how_to_fix.steps[0]?.owner ?? ('developer' as const),
      hours: c.effort === 'low' ? 1 : c.effort === 'medium' ? 3 : 6,
    });

    return {
      executive_summary: `Audit score: ${scoreSummary.score}/100 (${scoreSummary.label}). Prioritized ${cards.length} verified issue group(s) by impact over effort.`,
      what_is_working: ['Observed crawl telemetry separated from inferred recommendations.'],
      roadmap: {
        this_week: sorted.slice(0, 3).map(toItem),
        this_month: sorted.slice(3, 7).map(toItem),
        next_90_days: sorted.slice(7).map(toItem),
      },
    };
  }
}
