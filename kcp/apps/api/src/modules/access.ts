import {
  canSeeAllHandovers,
  canViewHandover,
  isManager,
  type HandoverParticipantRole,
  type ItemActor,
} from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import type { TenantInfo } from '../lib/context.js';
import { notFound } from '../lib/errors.js';
import { prisma, type Db } from '../lib/prisma.js';

/**
 * Every tenant query starts from `organizationId: t.orgId`. These helpers centralize the
 * visibility rules so no module re-implements (and possibly weakens) them.
 */

/** Managers see all handovers of their organization; everybody else only those they take part in. */
export function visibleHandoverWhere(t: TenantInfo, userId: string): Prisma.HandoverWhereInput {
  return canSeeAllHandovers(t.roles)
    ? { organizationId: t.orgId }
    : { organizationId: t.orgId, participants: { some: { userId } } };
}

/** Knowledge visibility: ORGANIZATION (everyone), HANDOVER_ONLY (participants), RESTRICTED (owner/managers). */
export function readableEntryWhere(t: TenantInfo, userId: string): Prisma.KnowledgeEntryWhereInput {
  if (isManager(t.roles)) return { organizationId: t.orgId };
  return {
    organizationId: t.orgId,
    OR: [
      { visibility: 'ORGANIZATION' },
      { ownerId: userId },
      { createdById: userId },
      {
        visibility: 'HANDOVER_ONLY',
        handoverItems: { some: { handover: { participants: { some: { userId } } } } },
      },
    ],
  };
}

export async function getHandoverForUser(
  t: TenantInfo,
  userId: string,
  handoverId: string,
  db: Db = prisma,
) {
  const handover = await db.handover.findFirst({ where: { id: handoverId, organizationId: t.orgId } });
  if (!handover) throw notFound();
  const rows = await db.handoverParticipant.findMany({
    where: { handoverId, organizationId: t.orgId, userId },
    select: { role: true },
  });
  const participantRoles: HandoverParticipantRole[] = rows.map((r) => r.role);
  // Not visible => 404 (never reveal that the handover exists).
  if (!canViewHandover(t.roles, participantRoles)) throw notFound();
  return { handover, participantRoles };
}

export async function getItemForUser(t: TenantInfo, userId: string, itemId: string, db: Db = prisma) {
  const item = await db.handoverItem.findFirst({ where: { id: itemId, organizationId: t.orgId } });
  if (!item) throw notFound();
  const { handover, participantRoles } = await getHandoverForUser(t, userId, item.handoverId, db);
  return { item, handover, participantRoles };
}

export function actorFor(
  t: TenantInfo,
  userId: string,
  participantRoles: HandoverParticipantRole[],
  item: { assigneeId: string | null; submittedById: string | null },
): ItemActor {
  return {
    userId,
    orgRoles: t.roles,
    participantRoles,
    isAssignee: item.assigneeId === userId,
    isSubmitter: item.submittedById === userId,
  };
}

/** Participants of a handover grouped by role (ids only). */
export interface ParticipantIds {
  transmitters: string[];
  successors: string[];
  supervisors: string[];
  all: string[];
}

export async function participantIdsByRole(db: Db, orgId: string, handoverId: string): Promise<ParticipantIds> {
  const rows = await db.handoverParticipant.findMany({
    where: { organizationId: orgId, handoverId },
    select: { userId: true, role: true },
  });
  const by = (role: HandoverParticipantRole): string[] =>
    rows.filter((r) => r.role === role).map((r) => r.userId);
  return {
    transmitters: by('TRANSMITTER'),
    successors: by('SUCCESSOR'),
    supervisors: by('SUPERVISOR'),
    all: [...new Set(rows.map((r) => r.userId))],
  };
}
