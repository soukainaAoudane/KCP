/**
 * Domain enumerations shared by API, database schema (Phase 1) and UI.
 * Declared as const tuples so they can feed Zod enums and Prisma enums alike.
 * Human-readable French labels belong to the i18n layer, not here.
 */

export const ORG_TYPES = ['ASSOCIATION', 'COMPANY'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

/** Organization-level roles (stored as an array on a membership). */
export const ORG_ROLES = ['ORG_ADMIN', 'MANAGER', 'TRANSMITTER', 'SUCCESSOR', 'COLLABORATOR'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

/** Contextual roles within one handover (a handover may have several of each). */
export const HANDOVER_PARTICIPANT_ROLES = ['TRANSMITTER', 'SUCCESSOR', 'SUPERVISOR'] as const;
export type HandoverParticipantRole = (typeof HANDOVER_PARTICIPANT_ROLES)[number];

export const HANDOVER_REASONS = [
  'EMPLOYEE_DEPARTURE',
  'ROLE_CHANGE',
  'PROJECT_COMPLETION',
  'COMMITTEE_RENEWAL',
  'TEMPORARY_ABSENCE',
  'OTHER',
] as const;
export type HandoverReason = (typeof HANDOVER_REASONS)[number];

export const HANDOVER_STATUSES = [
  'DRAFT',
  'IN_PROGRESS',
  'PENDING_REVIEW',
  'COMPLETED',
  'CANCELLED',
] as const;
export type HandoverStatus = (typeof HANDOVER_STATUSES)[number];

export const ITEM_STATUSES = [
  'TO_TRANSMIT',
  'IN_PROGRESS',
  'SUBMITTED',
  'NEEDS_CLARIFICATION',
  'VALIDATED',
  'BLOCKED',
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const KNOWLEDGE_VISIBILITIES = ['ORGANIZATION', 'HANDOVER_ONLY', 'RESTRICTED'] as const;
export type KnowledgeVisibility = (typeof KNOWLEDGE_VISIBILITIES)[number];

export const PLAN_CODES = ['STARTER', 'TEAM', 'BUSINESS'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const COMMENT_KINDS = ['COMMENT', 'CLARIFICATION_REQUEST', 'RESPONSE'] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];

export const LOCALES = ['fr', 'en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export const NOTIFICATION_TYPES = [
  'INVITATION_ACCEPTED',
  'ASSIGNMENT',
  'HANDOVER_STARTED',
  'ITEM_SUBMITTED',
  'CLARIFICATION_REQUESTED',
  'CLARIFICATION_RESPONDED',
  'ITEM_VALIDATED',
  'COMMENT_ADDED',
  'HANDOVER_REVIEW',
  'HANDOVER_COMPLETED',
  'HANDOVER_CANCELLED',
  'DEADLINE_APPROACHING',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
