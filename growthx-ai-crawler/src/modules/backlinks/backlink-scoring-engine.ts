/**
 * Engine 6 — Reigel 3-Axis Explainable Scoring System
 *
 * Computes three independent, explainable scores with documented initial weights:
 * 1. Quality Score (0-100 | null when insufficient evidence)
 * 2. Policy Risk Score (0-100) & Level (LOW | MEDIUM | HIGH | CRITICAL | UNKNOWN)
 * 3. Confidence Score (0-100) & Band (HIGH | MEDIUM | LOW | INSUFFICIENT_EVIDENCE)
 *
 * Rule: A high Quality Score NEVER overrides a confirmed or high Policy Risk.
 */

export const SCORING_VERSION = 'reigel-bl-score-1.0';

export interface ScoreFactor {
  factor: string;
  points: number;
  maxPoints: number;
  reason: string;
}

export interface BacklinkScoreBreakdown {
  scoringVersion: string;
  qualityScore: number | null;
  qualityBand: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_EVIDENCE';
  policyRiskScore: number;
  policyRiskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'UNKNOWN';
  confidenceScore: number;
  confidenceBand: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_EVIDENCE';
  qualityFactors: ScoreFactor[];
  riskFactors: ScoreFactor[];
  confidenceFactors: ScoreFactor[];
}

export interface ScoreBacklinkInput {
  sourceUrl: string;
  referringDomain: string;
  targetUrl: string;
  status: string; // VERIFIED | UNVERIFIED | MISSING | LOST | BLOCKED | UNKNOWN
  followState: string; // FOLLOWED | QUALIFIED | MIXED | UNKNOWN
  rel: string[];
  placements: string[];
  anchorText: string | null;
  surroundingText?: string | null;
  lastVerifiedAt: Date | null;
  destinationReady: boolean | null; // true = HTTP 200 indexable, false = broken/non-indexable, null = unknown
  businessKeywords: string[]; // Business DNA industry + offerings + city + seed keywords
  providerConfirmed?: boolean; // true if also observed in DataForSEO / external provider
}

const SPONSORED_HINT_RE = /\b(sponsored\s+post|paid\s+partnership|advertorial|paid\s+placement)\b/i;

export function scoreBacklink(input: ScoreBacklinkInput): BacklinkScoreBreakdown {
  const qualityFactors: ScoreFactor[] = [];
  const riskFactors: ScoreFactor[] = [];
  const confidenceFactors: ScoreFactor[] = [];

  // ── 1. CONFIDENCE SCORE (0-100) ──
  const isVerified = input.status === 'VERIFIED' && input.lastVerifiedAt !== null;
  const ageDays = input.lastVerifiedAt
    ? Math.max(0, (Date.now() - input.lastVerifiedAt.getTime()) / 86_400_000)
    : null;

  const verificationPts = isVerified ? (ageDays !== null && ageDays <= 14 ? 40 : 28) : 0;
  confidenceFactors.push({
    factor: 'Live HTTP Verification',
    points: verificationPts,
    maxPoints: 40,
    reason: isVerified
      ? `Verified live ${ageDays !== null ? `${Math.round(ageDays)}d ago` : ''}`.trim()
      : `Not live-verified (status: ${input.status})`,
  });

  let completenessPts = 0;
  if (input.anchorText) completenessPts += 10;
  if (input.placements.length > 0 && !input.placements.every((p) => p === 'UNKNOWN')) completenessPts += 10;
  if (input.surroundingText) completenessPts += 10;
  if (input.destinationReady !== null) completenessPts += 10;
  confidenceFactors.push({
    factor: 'Evidence Completeness',
    points: completenessPts,
    maxPoints: 40,
    reason: `${completenessPts / 10}/4 link evidence fields observed (anchor, placement, context, target readiness)`,
  });

  const agreementPts = isVerified && input.providerConfirmed ? 20 : isVerified || input.providerConfirmed ? 10 : 0;
  confidenceFactors.push({
    factor: 'Source Agreement',
    points: agreementPts,
    maxPoints: 20,
    reason:
      isVerified && input.providerConfirmed
        ? 'Confirmed by both live crawler and external index'
        : isVerified
          ? 'Observed by live crawler only'
          : input.providerConfirmed
            ? 'Reported by external index only (unverified live)'
            : 'Single unverified source',
  });

  const confidenceScore = confidenceFactors.reduce((sum, f) => sum + f.points, 0);
  const confidenceBand: BacklinkScoreBreakdown['confidenceBand'] =
    confidenceScore < 30
      ? 'INSUFFICIENT_EVIDENCE'
      : confidenceScore >= 75
        ? 'HIGH'
        : confidenceScore >= 50
          ? 'MEDIUM'
          : 'LOW';

  // ── 2. POLICY RISK SCORE (0-100, lower is safer) ──
  const rels = new Set((input.rel || []).map((r) => r.toLowerCase()));
  const textBlob = `${input.anchorText || ''} ${input.surroundingText || ''}`;

  if (
    input.followState === 'FOLLOWED' &&
    !rels.has('sponsored') &&
    !rels.has('nofollow') &&
    SPONSORED_HINT_RE.test(textBlob)
  ) {
    riskFactors.push({
      factor: 'Unqualified Sponsored Indicator',
      points: 60,
      maxPoints: 60,
      reason: 'Followed link has sponsored/advertorial context without rel="sponsored" or rel="nofollow".',
    });
  }

  if (
    input.followState === 'FOLLOWED' &&
    (input.placements.includes('FOOTER') || input.placements.includes('NAVIGATION')) &&
    !input.placements.includes('CONTENT')
  ) {
    riskFactors.push({
      factor: 'Template / Footer Placement',
      points: 20,
      maxPoints: 20,
      reason: 'Followed link appears only in footer or navigation template rather than editorial content.',
    });
  }

  if (input.followState === 'FOLLOWED' && (!input.anchorText || !input.anchorText.trim())) {
    riskFactors.push({
      factor: 'Empty Followed Anchor',
      points: 15,
      maxPoints: 15,
      reason: 'Followed link has no visible anchor text or image alt text.',
    });
  }

  const policyRiskScore = Math.min(100, riskFactors.reduce((sum, f) => sum + f.points, 0));
  const policyRiskLevel: BacklinkScoreBreakdown['policyRiskLevel'] =
    confidenceBand === 'INSUFFICIENT_EVIDENCE'
      ? 'UNKNOWN'
      : policyRiskScore >= 70
        ? 'CRITICAL'
        : policyRiskScore >= 45
          ? 'HIGH'
          : policyRiskScore >= 20
            ? 'MEDIUM'
            : 'LOW';

  // ── 3. QUALITY SCORE (0-100 | null when insufficient evidence) ──
  if (confidenceBand === 'INSUFFICIENT_EVIDENCE') {
    return {
      scoringVersion: SCORING_VERSION,
      qualityScore: null,
      qualityBand: 'INSUFFICIENT_EVIDENCE',
      policyRiskScore,
      policyRiskLevel,
      confidenceScore,
      confidenceBand,
      qualityFactors: [
        {
          factor: 'Insufficient Evidence',
          points: 0,
          maxPoints: 100,
          reason: 'Verify the referring page live before computing a Reigel quality score.',
        },
      ],
      riskFactors,
      confidenceFactors,
    };
  }

  // Placement (max 30)
  const placementPts = input.placements.includes('CONTENT')
    ? 30
    : input.placements.includes('SIDEBAR')
      ? 14
      : input.placements.includes('NAVIGATION') || input.placements.includes('FOOTER')
        ? 8
        : 12;
  qualityFactors.push({
    factor: 'Editorial Placement',
    points: placementPts,
    maxPoints: 30,
    reason: input.placements.includes('CONTENT')
      ? 'Placed inside main editorial content'
      : `Placement: ${input.placements.join(', ') || 'UNKNOWN'}`,
  });

  // Business DNA Topical Relevance (max 30)
  const hay = `${input.sourceUrl} ${input.referringDomain} ${input.anchorText || ''} ${input.surroundingText || ''}`.toLowerCase();
  const matchedTerms = input.businessKeywords
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 3 && hay.includes(k));
  const uniqueMatches = [...new Set(matchedTerms)];
  const relevancePts = Math.min(30, uniqueMatches.length * 10);
  qualityFactors.push({
    factor: 'Business DNA Relevance',
    points: relevancePts,
    maxPoints: 30,
    reason:
      uniqueMatches.length > 0
        ? `Matched business signals: ${uniqueMatches.slice(0, 4).join(', ')}`
        : 'No direct Business DNA keyword match in observed link context',
  });

  // Destination Health (max 20)
  const destPts = input.destinationReady === true ? 20 : input.destinationReady === false ? 0 : 10;
  qualityFactors.push({
    factor: 'Destination Page Health',
    points: destPts,
    maxPoints: 20,
    reason:
      input.destinationReady === true
        ? 'Destination page is HTTP 200 and indexable'
        : input.destinationReady === false
          ? 'Destination page has a technical/indexability issue'
          : 'Destination readiness not audited yet',
  });

  // Link Equity / Qualification (max 20)
  const equityPts =
    input.followState === 'FOLLOWED'
      ? 20
      : input.followState === 'MIXED'
        ? 14
        : input.followState === 'QUALIFIED'
          ? 8
          : 6;
  qualityFactors.push({
    factor: 'Link Qualification',
    points: equityPts,
    maxPoints: 20,
    reason: `Follow state: ${input.followState}`,
  });

  const qualityScore = Math.min(100, qualityFactors.reduce((sum, f) => sum + f.points, 0));
  const qualityBand: BacklinkScoreBreakdown['qualityBand'] =
    qualityScore >= 70 ? 'HIGH' : qualityScore >= 40 ? 'MEDIUM' : 'LOW';

  return {
    scoringVersion: SCORING_VERSION,
    qualityScore,
    qualityBand,
    policyRiskScore,
    policyRiskLevel,
    confidenceScore,
    confidenceBand,
    qualityFactors,
    riskFactors,
    confidenceFactors,
  };
}
