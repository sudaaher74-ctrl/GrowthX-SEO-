import { BadRequestException, ForbiddenException } from '@nestjs/common';

/**
 * 17-State Opportunity-to-Outcome Execution Graph (Master Spec Section 22)
 *
 * Strictly enforces valid transitions and mandatory human approval stages:
 * - Outreach cannot be prepared or sent without explicit USER approval (`APPROVED`).
 * - Policy-blocked opportunities cannot jump to `APPROVED` or `OUTREACH_SENT`.
 */
export const OPPORTUNITY_STATES = [
  'DISCOVERED',
  'EVIDENCE_PENDING',
  'QUALIFIED',
  'NEEDS_PAGE_IMPROVEMENT',
  'NEEDS_CONTENT',
  'READY_FOR_REVIEW',
  'APPROVED',
  'OUTREACH_PREPARED',
  'OUTREACH_SENT',
  'RESPONSE_RECEIVED',
  'PLACEMENT_PENDING',
  'BACKLINK_VERIFIED',
  'MONITORING',
  'IMPACT_MEASURED',
  'CLOSED',
  'REJECTED',
  'BLOCKED_BY_POLICY',
] as const;

export type OpportunityLifecycleState = (typeof OPPORTUNITY_STATES)[number];
export type LifecycleActorType = 'SYSTEM' | 'USER';

export const ALLOWED_TRANSITIONS: Record<OpportunityLifecycleState, readonly OpportunityLifecycleState[]> = {
  DISCOVERED: ['EVIDENCE_PENDING', 'QUALIFIED', 'BLOCKED_BY_POLICY', 'REJECTED'],
  EVIDENCE_PENDING: ['QUALIFIED', 'BLOCKED_BY_POLICY', 'REJECTED', 'CLOSED'],
  QUALIFIED: ['NEEDS_PAGE_IMPROVEMENT', 'NEEDS_CONTENT', 'READY_FOR_REVIEW', 'BLOCKED_BY_POLICY', 'REJECTED'],
  NEEDS_PAGE_IMPROVEMENT: ['NEEDS_CONTENT', 'READY_FOR_REVIEW', 'BLOCKED_BY_POLICY', 'REJECTED', 'CLOSED'],
  NEEDS_CONTENT: ['READY_FOR_REVIEW', 'BLOCKED_BY_POLICY', 'REJECTED', 'CLOSED'],
  READY_FOR_REVIEW: ['APPROVED', 'NEEDS_PAGE_IMPROVEMENT', 'NEEDS_CONTENT', 'REJECTED', 'BLOCKED_BY_POLICY'],
  APPROVED: ['OUTREACH_PREPARED', 'BACKLINK_VERIFIED', 'CLOSED', 'REJECTED', 'BLOCKED_BY_POLICY'],
  OUTREACH_PREPARED: ['OUTREACH_SENT', 'CLOSED', 'REJECTED', 'BLOCKED_BY_POLICY'],
  OUTREACH_SENT: ['RESPONSE_RECEIVED', 'PLACEMENT_PENDING', 'BACKLINK_VERIFIED', 'CLOSED'],
  RESPONSE_RECEIVED: ['PLACEMENT_PENDING', 'BACKLINK_VERIFIED', 'CLOSED', 'REJECTED'],
  PLACEMENT_PENDING: ['BACKLINK_VERIFIED', 'CLOSED'],
  BACKLINK_VERIFIED: ['MONITORING', 'IMPACT_MEASURED', 'CLOSED'],
  MONITORING: ['IMPACT_MEASURED', 'CLOSED'],
  IMPACT_MEASURED: ['MONITORING', 'CLOSED'],
  CLOSED: ['READY_FOR_REVIEW'],
  REJECTED: ['READY_FOR_REVIEW'],
  BLOCKED_BY_POLICY: ['READY_FOR_REVIEW', 'REJECTED', 'CLOSED'],
};

const USER_ONLY_TARGET_STATES = new Set<OpportunityLifecycleState>([
  'APPROVED',
  'OUTREACH_SENT',
  'REJECTED',
]);

export function isValidLifecycleState(value: string): value is OpportunityLifecycleState {
  return (OPPORTUNITY_STATES as readonly string[]).includes(value);
}

export function assertValidTransition(
  fromState: string,
  toState: string,
  actorType: LifecycleActorType,
): { from: OpportunityLifecycleState; to: OpportunityLifecycleState } {
  if (!isValidLifecycleState(fromState)) {
    throw new BadRequestException(`Invalid current lifecycle state: ${fromState}`);
  }
  if (!isValidLifecycleState(toState)) {
    throw new BadRequestException(`Invalid target lifecycle state: ${toState}`);
  }
  if (fromState === toState) {
    throw new BadRequestException(`Opportunity is already in state ${toState}.`);
  }

  const allowed = ALLOWED_TRANSITIONS[fromState];
  if (!allowed.includes(toState)) {
    throw new BadRequestException(
      `Cannot transition opportunity from ${fromState} to ${toState}. Allowed next states: ${allowed.join(', ')}.`,
    );
  }

  if (USER_ONLY_TARGET_STATES.has(toState) && actorType !== 'USER') {
    throw new ForbiddenException(
      `Transition to ${toState} requires explicit human user approval and cannot be performed automatically.`,
    );
  }

  return { from: fromState, to: toState };
}
