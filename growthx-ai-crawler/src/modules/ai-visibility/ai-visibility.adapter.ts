import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { FindingAdapter, NormalisedFinding } from '../opportunities/finding-adapter.interface';
import * as crypto from 'crypto';

const NON_COMPETITOR_DOMAINS = new Set([
  'github.com',
  'gitlab.com',
  'play.google.com',
  'apps.apple.com',
  'youtube.com',
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'reddit.com',
  'wikipedia.org',
  'justdial.com',
  'indiamart.com',
  'sulekha.com',
  'amazon.in',
  'amazon.com',
  'flipkart.com',
  'medium.com',
  'quora.com',
]);

function isNonCompetitorSource(rawDomain: string): boolean {
  const clean = rawDomain.trim().toLowerCase().replace(/^www\./, '');
  for (const d of NON_COMPETITOR_DOMAINS) {
    if (clean === d || clean.endsWith(`.${d}`)) return true;
  }
  return false;
}

@Injectable()
export class AiVisibilityAdapter implements FindingAdapter {
  private readonly logger = new Logger(AiVisibilityAdapter.name);
  source = 'MARKET' as const;

  constructor(private readonly prisma: PrismaService) {}

  private formatEngine(provider: string, model?: string | null): string {
    const m = (model || '').trim();
    const lower = `${provider} ${m}`.toLowerCase();
    const shortModel = m.includes('/') ? m.split('/').pop()! : m;
    let family = provider;
    if (lower.includes('gpt') || lower.includes('openai')) family = 'ChatGPT';
    else if (lower.includes('claude') || lower.includes('anthropic')) family = 'Claude';
    else if (lower.includes('gemini') || lower.includes('google')) family = 'Gemini';
    else if (lower.includes('perplexity') || lower.includes('sonar')) family = 'Perplexity';
    else if (lower.includes('grok') || lower.includes('x-ai')) family = 'Grok';
    else if (lower.includes('sarvam')) family = 'Sarvam';
    else if (provider === 'OPENROUTER') family = shortModel || 'ChatGPT';
    return shortModel && shortModel.toLowerCase() !== family.toLowerCase()
      ? `${family} (${shortModel})`
      : family;
  }

  async collect(projectId: string): Promise<NormalisedFinding[]> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        websites: { select: { domain: true }, take: 1 },
      },
    });

    if (!project) return [];

    const organizationId = project.organizationId;
    const businessName = project.name || project.websites[0]?.domain || 'your business';
    const domain = (project.websites[0]?.domain || '').toLowerCase().replace(/^www\./, '');

    // 1. Locate the latest COMPLETED/PARTIAL scan AND check whether a newer scan failed/incomplete
    const [latestJourney, latestCompletedScan, latestOverallScan] = await Promise.all([
      this.prisma.aiVisibilityJourney.findFirst({
        where: { projectId, scanId: { not: null } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.aiVisibilityScan.findFirst({
        where: {
          projectId,
          status: { in: ['COMPLETED', 'PARTIAL'] },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.aiVisibilityScan.findFirst({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const latestJourneyCompleted =
      latestJourney && ['COMPLETED', 'READY'].includes(String(latestJourney.status || '').toUpperCase());
    const scanId = (latestJourneyCompleted ? latestJourney?.scanId : null) || latestCompletedScan?.id;

    // Never surface findings from a failed/incomplete scan with no completed baseline
    if (!scanId) return [];

    const sourceScanDate =
      (latestCompletedScan?.id === scanId ? latestCompletedScan.createdAt : latestJourney?.createdAt) ??
      latestCompletedScan?.createdAt ??
      new Date();
    const scanDateLabel = new Date(sourceScanDate).toISOString().slice(0, 10);
    const newerRunIncomplete = Boolean(
      (latestOverallScan &&
        latestOverallScan.id !== scanId &&
        !['COMPLETED', 'PARTIAL'].includes(String(latestOverallScan.status || '').toUpperCase())) ||
        (latestJourney &&
          !latestJourneyCompleted &&
          latestJourney.createdAt &&
          new Date(latestJourney.createdAt).getTime() >= new Date(sourceScanDate).getTime()),
    );
    const scanProvenanceEvidence = [
      {
        label: 'Source Scan',
        value: `${scanDateLabel} (${scanId.slice(0, 8)})`,
        source: 'AI Visibility Scan',
      },
      ...(newerRunIncomplete
        ? [
            {
              label: 'Scan Freshness',
              value: `From prior completed scan (${scanDateLabel}) — latest AI Visibility run did not complete`,
              source: 'Scan Status',
            },
          ]
        : []),
    ];

    // 2. Fetch all successfully saved assistant responses
    const responses = await this.prisma.aiVisibilityResponse.findMany({
      where: {
        scanRun: { scanId },
        errorMessage: null,
      },
      include: {
        prompt: true,
        mentions: true,
        citations: true,
        analysis: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!responses.length) return [];

    const findings: NormalisedFinding[] = [];
    const seenFingerprints = new Set<string>();

    // 3. Track competitor wins and omitted responses grouped by (provider, model)
    const lossesByCompetitor = new Map<
      string,
      { promptText: string; provider: string; model: string }[]
    >();
    const responsesByEngine = new Map<
      string,
      {
        provider: string;
        model: string;
        total: number;
        omitted: { promptId: string; promptText: string }[];
      }
    >();

    for (const r of responses) {
      const promptText = r.prompt?.text || r.promptText;
      const promptId = r.prompt?.id || r.promptId || promptText;
      const customerCited = Boolean(
        domain &&
          r.citations.some((c) => c.domain?.trim().toLowerCase().replace(/^www\./, '').includes(domain)),
      );
      const customerMentioned =
        r.mentions.some((m) => m.isCustomer) || (r.analysis?.brandMentioned ?? false) || customerCited;
      const customerRecommended =
        r.mentions.some((m) => m.isCustomer && (m.recommended || m.shortlisted)) ||
        (r.analysis?.recommended ?? false);

      const competitorNames = new Set<string>();

      // Competitors named in mentions
      for (const m of r.mentions) {
        if (!m.isCustomer && m.brandName?.trim()) {
          competitorNames.add(m.brandName.trim());
        }
      }

      // External domains cited in response links (exclude non-competitor platforms/directories)
      for (const c of r.citations) {
        if (!c.brandMentioned && c.domain?.trim()) {
          const clean = c.domain.trim().toLowerCase().replace(/^www\./, '');
          if ((!domain || !clean.includes(domain)) && !isNonCompetitorSource(clean)) {
            competitorNames.add(c.domain.trim());
          }
        }
      }

      // If customer was NOT recommended and competitors were cited / recommended
      if (!customerRecommended && competitorNames.size > 0) {
        for (const comp of competitorNames) {
          if (!lossesByCompetitor.has(comp)) {
            lossesByCompetitor.set(comp, []);
          }
          lossesByCompetitor.get(comp)!.push({
            promptText,
            provider: r.provider,
            model: r.model,
          });
        }
      }

      const engineKey = `${r.provider || 'UNKNOWN'}::${(r.model || 'unknown').trim()}`;
      if (!responsesByEngine.has(engineKey)) {
        responsesByEngine.set(engineKey, {
          provider: r.provider || 'UNKNOWN',
          model: (r.model || '').trim(),
          total: 0,
          omitted: [],
        });
      }
      const bucket = responsesByEngine.get(engineKey)!;
      bucket.total += 1;
      if (!customerMentioned) {
        bucket.omitted.push({ promptId, promptText });
      }
    }

    // 4. Generate finding for each competitor winning recommendation/citation share
    for (const [competitorName, lostPrompts] of lossesByCompetitor.entries()) {
      const slug = competitorName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const fingerprint = crypto
        .createHash('sha1')
        .update(`ai-loss|${projectId}|${slug}`)
        .digest('hex')
        .slice(0, 24);

      if (seenFingerprints.has(fingerprint)) continue;
      seenFingerprints.add(fingerprint);

      const uniquePrompts = Array.from(new Set(lostPrompts.map((p) => p.promptText)));
      const sample = lostPrompts[0];

      findings.push({
        projectId,
        organizationId,
        fingerprint,
        source: this.source,
        category: 'COMPETITOR',
        title: `AI models cite ${competitorName} instead of your business`,
        summary: `Across ${uniquePrompts.length} buyer ${uniquePrompts.length === 1 ? 'query' : 'queries'}, AI assistants (including ${this.formatEngine(sample.provider, sample.model)}) suggested ${competitorName} but did not recommend your brand.`,
        recommendedAction: `Publish dedicated comparison and solution pages targeting these buyer queries, update local citations, and add structured entity schemas to earn recommendation share over ${competitorName}.`,
        evidence: [
          { label: 'Competitor', value: competitorName, source: 'AI Visibility Scan' },
          { label: 'Lost Queries', value: uniquePrompts.length.toString(), source: 'AI Mentions' },
          { label: 'Example Query', value: sample.promptText, source: 'AI Prompts' },
          { label: 'AI Engine', value: this.formatEngine(sample.provider, sample.model), source: 'AI Responses' },
          ...scanProvenanceEvidence,
        ],
        potential: 'HIGH',
        effort: 'MEDIUM',
        confidence: 90,
        impact: 85,
        fixClass: 'MANUAL',
        affectedPages: [],
        affectedCount: uniquePrompts.length,
        detailType: 'AI_VISIBILITY_LOSS',
        detailRef: competitorName,
      });
    }

    // 5. Brand omissions per (provider, model) using exact response counts
    for (const [engineKey, bucket] of responsesByEngine.entries()) {
      if (bucket.omitted.length === 0) continue;
      const engineLabel = this.formatEngine(bucket.provider, bucket.model);
      const uniqueOmittedPrompts = Array.from(new Set(bucket.omitted.map((p) => p.promptId)));
      const fp = crypto
        .createHash('sha1')
        .update(`ai-zero-visibility|${projectId}|${engineKey}`)
        .digest('hex')
        .slice(0, 24);

      if (!seenFingerprints.has(fp)) {
        seenFingerprints.add(fp);
        const sample = bucket.omitted[0];
        findings.push({
          projectId,
          organizationId,
          fingerprint: fp,
          source: this.source,
          category: 'CONTENT',
          title: `Brand not mentioned in ${bucket.omitted.length} of ${bucket.total} sampled responses from ${engineLabel}`,
          summary: `In ${bucket.omitted.length} of ${bucket.total} sampled ${engineLabel} responses (${uniqueOmittedPrompts.length} distinct prompt${uniqueOmittedPrompts.length === 1 ? '' : 's'}), ${businessName} was not cited or mentioned. Other engines or runs may differ.`,
          recommendedAction: `Consider creating content targeting these buyer prompts and adding relevant structured data (such as LocalBusiness schema where applicable) to improve eligibility for AI search citations.`,
          evidence: [
            { label: 'Omitted Responses', value: `${bucket.omitted.length} of ${bucket.total}`, source: 'AI Visibility Scan' },
            { label: 'Distinct Omitted Prompts', value: uniqueOmittedPrompts.length.toString(), source: 'Buyer Prompts' },
            { label: 'Example Query', value: sample.promptText, source: 'Buyer Prompts' },
            { label: 'AI Assistant', value: engineLabel, source: 'AI Engine' },
            ...scanProvenanceEvidence,
          ],
          potential: 'HIGH',
          effort: 'MEDIUM',
          confidence: 88,
          impact: 80,
          fixClass: 'MANUAL',
          affectedPages: [],
          affectedCount: bucket.omitted.length,
          detailType: 'AI_ZERO_VISIBILITY',
          detailRef: `${projectId}:${engineKey}`,
        });
      }
    }

    // 6. Incorporate actions from visibility journey analysis if available
    if (latestJourney?.analysis && Array.isArray(latestJourney.analysis)) {
      for (const assessment of latestJourney.analysis as any[]) {
        if (Array.isArray(assessment.actions)) {
          for (const action of assessment.actions) {
            if (!action.title?.trim()) continue;
            const actionSlug = action.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
            const fp = crypto
              .createHash('sha1')
              .update(`ai-journey-action|${projectId}|${actionSlug}`)
              .digest('hex')
              .slice(0, 24);

            if (!seenFingerprints.has(fp)) {
              seenFingerprints.add(fp);
              const steps = Array.isArray(action.steps) ? action.steps.join(' ') : '';
              findings.push({
                projectId,
                organizationId,
                fingerprint: fp,
                source: this.source,
                category: 'SEO',
                title: action.title,
                summary: steps || `Improvement identified by ${assessment.provider || 'AI Visibility'} to close competitive gaps in AI search answers.`,
                recommendedAction: action.measureBy || 'Implement proposed changes and monitor AI answer presence.',
                evidence: [
                  { label: 'Source Assistant', value: assessment.provider || 'AI Visibility', source: 'Visibility Journey' },
                  { label: 'Priority', value: action.priority || 'high', source: 'Action Assessment' },
                  ...(action.timeframe ? [{ label: 'Timeframe', value: action.timeframe, source: 'Plan' }] : []),
                ],
                potential: action.priority === 'high' ? 'HIGH' : 'MEDIUM',
                effort: 'MEDIUM',
                confidence: 85,
                impact: action.priority === 'high' ? 85 : 75,
                fixClass: 'MANUAL',
                affectedPages: [],
                affectedCount: 1,
                detailType: 'AI_JOURNEY_ACTION',
                detailRef: action.title,
              });
            }
          }
        }
      }
    }

    return findings;
  }
}
