import { describe, expect, it } from 'vitest';
import type { ItemActor } from '../src/workflow.js';
import {
  ITEM_TRANSITIONS,
  allowedItemTransitions,
  authorizeItemTransition,
  canTransitionHandover,
  checkCompletion,
  checkReviewReadiness,
  checkStartReadiness,
  computeProgress,
  isOverdue,
} from '../src/workflow.js';
import type { ItemStatus } from '../src/enums.js';

const actor = (over: Partial<ItemActor> = {}): ItemActor => ({
  userId: 'u1',
  orgRoles: ['COLLABORATOR'],
  participantRoles: [],
  isAssignee: false,
  isSubmitter: false,
  ...over,
});
const transmitter = actor({ participantRoles: ['TRANSMITTER'], isAssignee: true });
const successor = actor({ userId: 'u2', participantRoles: ['SUCCESSOR'] });
const base = { handoverStatus: 'IN_PROGRESS' as const, hasSubmissionMaterial: true };

describe('item transitions: structure', () => {
  it('VALIDATED is terminal', () => {
    expect(ITEM_TRANSITIONS.VALIDATED).toEqual([]);
  });
  it('every target status is a known status', () => {
    const known = Object.keys(ITEM_TRANSITIONS);
    for (const targets of Object.values(ITEM_TRANSITIONS)) {
      for (const t of targets) expect(known).toContain(t);
    }
  });
});

describe('authorizeItemTransition: happy path', () => {
  it('transmitter starts, submits; successor requests clarification; transmitter resubmits; successor validates', () => {
    expect(authorizeItemTransition({ ...base, from: 'TO_TRANSMIT', to: 'IN_PROGRESS', actor: transmitter }).ok).toBe(true);
    expect(authorizeItemTransition({ ...base, from: 'IN_PROGRESS', to: 'SUBMITTED', actor: transmitter }).ok).toBe(true);
    expect(
      authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'NEEDS_CLARIFICATION', actor: successor, comment: 'Précisez le budget' }).ok,
    ).toBe(true);
    expect(authorizeItemTransition({ ...base, from: 'NEEDS_CLARIFICATION', to: 'SUBMITTED', actor: transmitter }).ok).toBe(true);
    expect(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'VALIDATED', actor: successor }).ok).toBe(true);
  });
});

describe('authorizeItemTransition: guards', () => {
  const code = (r: ReturnType<typeof authorizeItemTransition>) => (r.ok ? 'OK' : r.code);

  it('rejects transitions outside the state machine', () => {
    expect(code(authorizeItemTransition({ ...base, from: 'TO_TRANSMIT', to: 'VALIDATED', actor: successor }))).toBe('INVALID_TRANSITION');
    expect(code(authorizeItemTransition({ ...base, from: 'VALIDATED', to: 'IN_PROGRESS', actor: transmitter }))).toBe('INVALID_TRANSITION');
  });
  it('requires an active handover', () => {
    for (const s of ['DRAFT', 'COMPLETED', 'CANCELLED'] as const) {
      expect(code(authorizeItemTransition({ ...base, handoverStatus: s, from: 'TO_TRANSMIT', to: 'IN_PROGRESS', actor: transmitter }))).toBe('HANDOVER_NOT_ACTIVE');
    }
  });
  it('only the transmitter side can submit', () => {
    expect(code(authorizeItemTransition({ ...base, from: 'IN_PROGRESS', to: 'SUBMITTED', actor: successor }))).toBe('FORBIDDEN');
    expect(code(authorizeItemTransition({ ...base, from: 'IN_PROGRESS', to: 'SUBMITTED', actor: actor({ orgRoles: ['ORG_ADMIN'] }) }))).toBe('FORBIDDEN');
  });
  it('only the reviewer side can validate or request clarification', () => {
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'VALIDATED', actor: transmitter }))).toBe('FORBIDDEN');
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'NEEDS_CLARIFICATION', actor: transmitter, comment: 'abc def' }))).toBe('FORBIDDEN');
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'VALIDATED', actor: actor() }))).toBe('FORBIDDEN');
  });
  it('managers can validate when not the submitter', () => {
    const manager = actor({ userId: 'm', orgRoles: ['MANAGER'] });
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'VALIDATED', actor: manager }))).toBe('OK');
  });
  it('forbids validating one’s own submission (separation of duties)', () => {
    const self = actor({ orgRoles: ['ORG_ADMIN'], isSubmitter: true });
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'VALIDATED', actor: self }))).toBe('SELF_VALIDATION');
  });
  it('requires a comment to request clarification', () => {
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'NEEDS_CLARIFICATION', actor: successor }))).toBe('COMMENT_REQUIRED');
    expect(code(authorizeItemTransition({ ...base, from: 'SUBMITTED', to: 'NEEDS_CLARIFICATION', actor: successor, comment: '  ' }))).toBe('COMMENT_REQUIRED');
  });
  it('requires a reason to block', () => {
    expect(code(authorizeItemTransition({ ...base, from: 'IN_PROGRESS', to: 'BLOCKED', actor: transmitter }))).toBe('REASON_REQUIRED');
    expect(code(authorizeItemTransition({ ...base, from: 'IN_PROGRESS', to: 'BLOCKED', actor: transmitter, blockedReason: 'Accès manquant' }))).toBe('OK');
  });
  it('refuses to submit an empty item', () => {
    expect(code(authorizeItemTransition({ ...base, hasSubmissionMaterial: false, from: 'IN_PROGRESS', to: 'SUBMITTED', actor: transmitter }))).toBe('SUBMISSION_EMPTY');
  });
});

describe('allowedItemTransitions (drives the UI)', () => {
  const tos = (from: ItemStatus, a: ItemActor) =>
    allowedItemTransitions({ from, actor: a, handoverStatus: 'IN_PROGRESS' }).map((t) => t.to);
  it('transmitter and reviewer see different actions on a submitted item', () => {
    expect(tos('SUBMITTED', transmitter)).toEqual([]);
    expect(tos('SUBMITTED', successor)).toEqual(['VALIDATED', 'NEEDS_CLARIFICATION']);
  });
  it('marks clarification comment and block reason as required', () => {
    const list = allowedItemTransitions({ from: 'SUBMITTED', actor: successor, handoverStatus: 'IN_PROGRESS' });
    expect(list.find((t) => t.to === 'NEEDS_CLARIFICATION')?.commentRequired).toBe(true);
    const blockable = allowedItemTransitions({ from: 'IN_PROGRESS', actor: transmitter, handoverStatus: 'IN_PROGRESS' });
    expect(blockable.find((t) => t.to === 'BLOCKED')?.reasonRequired).toBe(true);
  });
  it('offers nothing when the handover is not active', () => {
    expect(allowedItemTransitions({ from: 'TO_TRANSMIT', actor: transmitter, handoverStatus: 'DRAFT' })).toEqual([]);
  });
  it('offers nothing to an unrelated collaborator', () => {
    expect(tos('SUBMITTED', actor())).toEqual([]);
    expect(tos('TO_TRANSMIT', actor())).toEqual([]);
  });
});

describe('handover transitions and readiness', () => {
  it('follows the approved state machine', () => {
    expect(canTransitionHandover('DRAFT', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionHandover('DRAFT', 'COMPLETED')).toBe(false);
    expect(canTransitionHandover('IN_PROGRESS', 'PENDING_REVIEW')).toBe(true);
    expect(canTransitionHandover('PENDING_REVIEW', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionHandover('COMPLETED', 'IN_PROGRESS')).toBe(false);
    expect(canTransitionHandover('CANCELLED', 'DRAFT')).toBe(false);
  });
  it('start readiness lists every missing prerequisite', () => {
    expect(checkStartReadiness({ itemCount: 0, transmitterCount: 0, successorCount: 0 })).toHaveLength(3);
    expect(checkStartReadiness({ itemCount: 2, transmitterCount: 1, successorCount: 1 })).toEqual([]);
  });
  it('review readiness only looks at mandatory items', () => {
    expect(checkReviewReadiness([{ status: 'IN_PROGRESS', isMandatory: false }, { status: 'SUBMITTED', isMandatory: true }])).toEqual([]);
    expect(checkReviewReadiness([{ status: 'IN_PROGRESS', isMandatory: true }])).toHaveLength(1);
  });
  it('completion requires every mandatory item to be validated', () => {
    expect(checkCompletion([{ status: 'VALIDATED', isMandatory: true }, { status: 'TO_TRANSMIT', isMandatory: false }])).toEqual({ ok: true, unvalidatedMandatory: 0 });
    expect(checkCompletion([{ status: 'SUBMITTED', isMandatory: true }, { status: 'BLOCKED', isMandatory: true }])).toEqual({ ok: false, unvalidatedMandatory: 2 });
    expect(checkCompletion([])).toEqual({ ok: true, unvalidatedMandatory: 0 });
  });
});

describe('computeProgress', () => {
  it('returns zeros without items', () => {
    const p = computeProgress([]);
    expect(p.total).toBe(0);
    expect(p.percent).toBe(0);
    expect(p.mandatoryPercent).toBe(0);
  });
  it('counts each status and computes rounded percentages', () => {
    const p = computeProgress([
      { status: 'VALIDATED', isMandatory: true },
      { status: 'VALIDATED', isMandatory: false },
      { status: 'SUBMITTED', isMandatory: true },
      { status: 'NEEDS_CLARIFICATION', isMandatory: true },
      { status: 'BLOCKED', isMandatory: false },
      { status: 'IN_PROGRESS', isMandatory: true },
      { status: 'TO_TRANSMIT', isMandatory: true },
    ]);
    expect(p).toEqual({
      total: 7, toTransmit: 1, inProgress: 1, submitted: 1, needsClarification: 1, blocked: 1, validated: 2,
      mandatoryTotal: 5, mandatoryValidated: 1, percent: 29, mandatoryPercent: 20,
    });
  });
});

describe('isOverdue', () => {
  const now = new Date('2026-11-19T12:00:00Z');
  it('is overdue only when past due and not validated', () => {
    expect(isOverdue(new Date('2026-11-18T00:00:00Z'), 'IN_PROGRESS', now)).toBe(true);
    expect(isOverdue(new Date('2026-11-18T00:00:00Z'), 'VALIDATED', now)).toBe(false);
    expect(isOverdue(new Date('2026-11-20T00:00:00Z'), 'IN_PROGRESS', now)).toBe(false);
    expect(isOverdue(null, 'IN_PROGRESS', now)).toBe(false);
  });
});
