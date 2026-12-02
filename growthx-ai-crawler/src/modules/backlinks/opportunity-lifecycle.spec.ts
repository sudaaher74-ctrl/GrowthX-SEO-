import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  ALLOWED_TRANSITIONS,
  assertValidTransition,
  OPPORTUNITY_STATES,
} from './opportunity-lifecycle';

describe('Opportunity-to-Outcome 17-State Lifecycle Graph', () => {
  it('defines all 17 required lifecycle states and transition maps', () => {
    expect(OPPORTUNITY_STATES).toHaveLength(17);
    for (const state of OPPORTUNITY_STATES) {
      expect(Array.isArray(ALLOWED_TRANSITIONS[state])).toBe(true);
    }
  });

  it('prevents SYSTEM from approving or sending outreach without human approval', () => {
    expect(() => assertValidTransition('READY_FOR_REVIEW', 'APPROVED', 'SYSTEM')).toThrow(ForbiddenException);
    expect(() => assertValidTransition('OUTREACH_PREPARED', 'OUTREACH_SENT', 'SYSTEM')).toThrow(ForbiddenException);
  });

  it('allows USER to approve from READY_FOR_REVIEW and advance to outreach & verification', () => {
    expect(assertValidTransition('READY_FOR_REVIEW', 'APPROVED', 'USER')).toEqual({
      from: 'READY_FOR_REVIEW',
      to: 'APPROVED',
    });
    expect(assertValidTransition('APPROVED', 'OUTREACH_PREPARED', 'SYSTEM')).toEqual({
      from: 'APPROVED',
      to: 'OUTREACH_PREPARED',
    });
    expect(assertValidTransition('OUTREACH_PREPARED', 'OUTREACH_SENT', 'USER')).toEqual({
      from: 'OUTREACH_PREPARED',
      to: 'OUTREACH_SENT',
    });
    expect(assertValidTransition('OUTREACH_SENT', 'BACKLINK_VERIFIED', 'SYSTEM')).toEqual({
      from: 'OUTREACH_SENT',
      to: 'BACKLINK_VERIFIED',
    });
  });

  it('blocks skipping mandatory approval stages (e.g. DISCOVERED -> OUTREACH_SENT or BLOCKED_BY_POLICY -> APPROVED)', () => {
    expect(() => assertValidTransition('DISCOVERED', 'OUTREACH_SENT', 'USER')).toThrow(BadRequestException);
    expect(() => assertValidTransition('NEEDS_PAGE_IMPROVEMENT', 'APPROVED', 'USER')).toThrow(BadRequestException);
    expect(() => assertValidTransition('BLOCKED_BY_POLICY', 'APPROVED', 'USER')).toThrow(BadRequestException);
  });
});
