import type { HandoverParticipantRole, HandoverStatus, ItemStatus, OrgRole } from './enums.js';
import { isManager } from './permissions.js';

/* ------------------------------------------------------------------ */
/* Handover state machine                                              */
/* ------------------------------------------------------------------ */

export const HANDOVER_TRANSITIONS: Record<HandoverStatus, readonly HandoverStatus[]> = {
  DRAFT: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['PENDING_REVIEW', 'COMPLETED', 'CANCELLED'],
  PENDING_REVIEW: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionHandover(from: HandoverStatus, to: HandoverStatus): boolean {
  return HANDOVER_TRANSITIONS[from].includes(to);
}

export const ACTIVE_HANDOVER_STATUSES: readonly HandoverStatus[] = ['IN_PROGRESS', 'PENDING_REVIEW'];

/** Item workflow (submit, clarify, validate…) is only open while the handover is active. */
export function isItemWorkflowOpen(status: HandoverStatus): boolean {
  return ACTIVE_HANDOVER_STATUSES.includes(status);
}

export function isHandoverTerminal(status: HandoverStatus): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED';
}

/* ------------------------------------------------------------------ */
/* Item state machine                                                  */
/* ------------------------------------------------------------------ */

export const ITEM_TRANSITIONS: Record<ItemStatus, readonly ItemStatus[]> = {
  TO_TRANSMIT: ['IN_PROGRESS', 'SUBMITTED', 'BLOCKED'],
  IN_PROGRESS: ['SUBMITTED', 'BLOCKED'],
  SUBMITTED: ['VALIDATED', 'NEEDS_CLARIFICATION'],
  NEEDS_CLARIFICATION: ['SUBMITTED', 'IN_PROGRESS', 'BLOCKED'],
  BLOCKED: ['IN_PROGRESS'],
  VALIDATED: [],
};

/** Statuses in which the transmitter may still edit the transmitted content. */
export const ITEM_EDITABLE_STATUSES: readonly ItemStatus[] = [
  'TO_TRANSMIT',
  'IN_PROGRESS',
  'NEEDS_CLARIFICATION',
  'BLOCKED',
];

export interface ItemActor {
  userId: string;
  orgRoles: readonly OrgRole[];
  participantRoles: readonly HandoverParticipantRole[];
  isAssignee: boolean;
  /** True when this actor performed the latest submission of the item. */
  isSubmitter: boolean;
}

export function isTransmitterSide(actor: ItemActor): boolean {
  return actor.participantRoles.includes('TRANSMITTER') || actor.isAssignee;
}

export function isReviewerSide(actor: ItemActor): boolean {
  return (
    actor.participantRoles.includes('SUCCESSOR') ||
    actor.participantRoles.includes('SUPERVISOR') ||
    isManager(actor.orgRoles)
  );
}

export type TransitionErrorCode =
  | 'HANDOVER_NOT_ACTIVE'
  | 'INVALID_TRANSITION'
  | 'FORBIDDEN'
  | 'SELF_VALIDATION'
  | 'COMMENT_REQUIRED'
  | 'REASON_REQUIRED'
  | 'SUBMISSION_EMPTY';

export type TransitionResult =
  | { ok: true }
  | { ok: false; code: TransitionErrorCode; message: string };

const fail = (code: TransitionErrorCode, message: string): TransitionResult => ({
  ok: false,
  code,
  message,
});

/** Role-based part of the decision (no input requirements such as comments). */
function checkAccess(input: {
  from: ItemStatus;
  to: ItemStatus;
  actor: ItemActor;
  handoverStatus: HandoverStatus;
}): TransitionResult {
  const { from, to, actor, handoverStatus } = input;
  if (!isItemWorkflowOpen(handoverStatus)) {
    return fail('HANDOVER_NOT_ACTIVE', 'La transmission n’est pas en cours : action impossible.');
  }
  if (!ITEM_TRANSITIONS[from].includes(to)) {
    return fail('INVALID_TRANSITION', 'Transition de statut non autorisée pour cet élément.');
  }
  switch (to) {
    case 'IN_PROGRESS':
    case 'BLOCKED':
      return isTransmitterSide(actor) || isManager(actor.orgRoles)
        ? { ok: true }
        : fail('FORBIDDEN', 'Seul le transmetteur ou un responsable peut effectuer cette action.');
    case 'SUBMITTED':
      return isTransmitterSide(actor)
        ? { ok: true }
        : fail('FORBIDDEN', 'Seul le transmetteur peut soumettre cet élément.');
    case 'NEEDS_CLARIFICATION':
      return isReviewerSide(actor)
        ? { ok: true }
        : fail('FORBIDDEN', 'Seul le successeur ou un responsable peut demander une clarification.');
    case 'VALIDATED':
      if (!isReviewerSide(actor)) {
        return fail('FORBIDDEN', 'Seul le successeur ou un responsable peut valider cet élément.');
      }
      if (actor.isSubmitter) {
        return fail('SELF_VALIDATION', 'Vous ne pouvez pas valider une soumission que vous avez faite.');
      }
      return { ok: true };
    default:
      return fail('INVALID_TRANSITION', 'Transition de statut non autorisée pour cet élément.');
  }
}

export interface AuthorizeTransitionInput {
  from: ItemStatus;
  to: ItemStatus;
  actor: ItemActor;
  handoverStatus: HandoverStatus;
  comment?: string | undefined;
  blockedReason?: string | undefined;
  /** Content, a linked knowledge entry or at least one attachment exists on the item. */
  hasSubmissionMaterial: boolean;
}

const hasText = (value: string | undefined, min = 3): boolean => (value ?? '').trim().length >= min;

export function authorizeItemTransition(input: AuthorizeTransitionInput): TransitionResult {
  const access = checkAccess(input);
  if (!access.ok) return access;
  if (input.to === 'NEEDS_CLARIFICATION' && !hasText(input.comment)) {
    return fail('COMMENT_REQUIRED', 'Un commentaire est obligatoire pour demander une clarification.');
  }
  if (input.to === 'BLOCKED' && !hasText(input.blockedReason)) {
    return fail('REASON_REQUIRED', 'Un motif est obligatoire pour bloquer un élément.');
  }
  if (input.to === 'SUBMITTED' && !input.hasSubmissionMaterial) {
    return fail(
      'SUBMISSION_EMPTY',
      'Ajoutez du contenu, une fiche de connaissance ou une pièce jointe avant de soumettre.',
    );
  }
  return { ok: true };
}

export interface AllowedTransition {
  to: ItemStatus;
  commentRequired: boolean;
  reasonRequired: boolean;
}

/** Transitions the actor may attempt right now (used to drive the UI). */
export function allowedItemTransitions(input: {
  from: ItemStatus;
  actor: ItemActor;
  handoverStatus: HandoverStatus;
}): AllowedTransition[] {
  return ITEM_TRANSITIONS[input.from]
    .filter((to) => checkAccess({ ...input, to }).ok)
    .map((to) => ({
      to,
      commentRequired: to === 'NEEDS_CLARIFICATION',
      reasonRequired: to === 'BLOCKED',
    }));
}

/* ------------------------------------------------------------------ */
/* Readiness checks and progress                                       */
/* ------------------------------------------------------------------ */

export interface ProgressItem {
  status: ItemStatus;
  isMandatory: boolean;
}

export interface Progress {
  total: number;
  toTransmit: number;
  inProgress: number;
  submitted: number;
  needsClarification: number;
  blocked: number;
  validated: number;
  mandatoryTotal: number;
  mandatoryValidated: number;
  /** Validated items / all items, rounded. 0 when there is no item. */
  percent: number;
  mandatoryPercent: number;
}

export function computeProgress(items: readonly ProgressItem[]): Progress {
  const count = (status: ItemStatus): number => items.filter((i) => i.status === status).length;
  const mandatory = items.filter((i) => i.isMandatory);
  const validated = count('VALIDATED');
  const mandatoryValidated = mandatory.filter((i) => i.status === 'VALIDATED').length;
  const pct = (part: number, whole: number): number =>
    whole === 0 ? 0 : Math.round((part / whole) * 100);
  return {
    total: items.length,
    toTransmit: count('TO_TRANSMIT'),
    inProgress: count('IN_PROGRESS'),
    submitted: count('SUBMITTED'),
    needsClarification: count('NEEDS_CLARIFICATION'),
    blocked: count('BLOCKED'),
    validated,
    mandatoryTotal: mandatory.length,
    mandatoryValidated,
    percent: pct(validated, items.length),
    mandatoryPercent: pct(mandatoryValidated, mandatory.length),
  };
}

/** Problems preventing DRAFT → IN_PROGRESS (empty array = ready). */
export function checkStartReadiness(input: {
  itemCount: number;
  transmitterCount: number;
  successorCount: number;
}): string[] {
  const problems: string[] = [];
  if (input.itemCount < 1) problems.push('Ajoutez au moins un élément à transmettre.');
  if (input.transmitterCount < 1) problems.push('Ajoutez au moins un transmetteur.');
  if (input.successorCount < 1) problems.push('Ajoutez au moins un successeur.');
  return problems;
}

/** Problems preventing IN_PROGRESS → PENDING_REVIEW: mandatory items must be submitted or validated. */
export function checkReviewReadiness(items: readonly ProgressItem[]): string[] {
  const pending = items.filter(
    (i) => i.isMandatory && i.status !== 'SUBMITTED' && i.status !== 'VALIDATED',
  ).length;
  return pending > 0
    ? [`${pending} élément(s) obligatoire(s) n’ont pas encore été soumis.`]
    : [];
}

export function checkCompletion(items: readonly ProgressItem[]): {
  ok: boolean;
  unvalidatedMandatory: number;
} {
  const unvalidatedMandatory = items.filter(
    (i) => i.isMandatory && i.status !== 'VALIDATED',
  ).length;
  return { ok: unvalidatedMandatory === 0, unvalidatedMandatory };
}

export function isOverdue(
  dueDate: Date | null | undefined,
  status: ItemStatus,
  now: Date = new Date(),
): boolean {
  return dueDate != null && status !== 'VALIDATED' && dueDate.getTime() < now.getTime();
}
