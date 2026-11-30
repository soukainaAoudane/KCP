import type { HandoverParticipantRole, OrgRole } from './enums.js';

const ALL_ROLES = ['ORG_ADMIN', 'MANAGER', 'TRANSMITTER', 'SUCCESSOR', 'COLLABORATOR'] as const;

/**
 * Single permission matrix for organization-level actions.
 * The server is authoritative; the web app only uses server-computed hints.
 * Handover-contextual rules (participants) live in the helpers below and in workflow.ts.
 */
export const PERMISSIONS = {
  'org.update': ['ORG_ADMIN'],
  'plan.read': ['ORG_ADMIN', 'MANAGER'],
  'member.list': ALL_ROLES,
  'member.invite': ['ORG_ADMIN', 'MANAGER'],
  'member.manage': ['ORG_ADMIN'],
  'knowledge.read': ALL_ROLES,
  'knowledge.write': ['ORG_ADMIN', 'MANAGER', 'TRANSMITTER'],
  'knowledge.archive': ['ORG_ADMIN', 'MANAGER'],
  'category.manage': ['ORG_ADMIN', 'MANAGER'],
  'template.manage': ['ORG_ADMIN', 'MANAGER'],
  'handover.create': ['ORG_ADMIN', 'MANAGER'],
  'audit.read': ['ORG_ADMIN', 'MANAGER'],
} as const satisfies Record<string, readonly OrgRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function hasPermission(roles: readonly OrgRole[], permission: Permission): boolean {
  const allowed: readonly OrgRole[] = PERMISSIONS[permission];
  return roles.some((role) => allowed.includes(role));
}

/** Organization admins and managers (the "manager / handover supervisor" role). */
export function isManager(roles: readonly OrgRole[]): boolean {
  return roles.includes('ORG_ADMIN') || roles.includes('MANAGER');
}

/** Managers see every handover of the organization; others only those they take part in. */
export function canSeeAllHandovers(roles: readonly OrgRole[]): boolean {
  return isManager(roles);
}

export function canViewHandover(
  orgRoles: readonly OrgRole[],
  participantRoles: readonly HandoverParticipantRole[],
): boolean {
  return isManager(orgRoles) || participantRoles.length > 0;
}

/** Update, start, cancel, manage participants, complete (including justified exceptions). */
export function canManageHandover(
  orgRoles: readonly OrgRole[],
  participantRoles: readonly HandoverParticipantRole[],
): boolean {
  return isManager(orgRoles) || participantRoles.includes('SUPERVISOR');
}

export function canAddHandoverItem(
  orgRoles: readonly OrgRole[],
  participantRoles: readonly HandoverParticipantRole[],
): boolean {
  return canManageHandover(orgRoles, participantRoles) || participantRoles.includes('TRANSMITTER');
}

export function canViewReport(
  orgRoles: readonly OrgRole[],
  participantRoles: readonly HandoverParticipantRole[],
): boolean {
  return canViewHandover(orgRoles, participantRoles);
}
