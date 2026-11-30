import {
  canAddHandoverItem,
  canManageHandover,
  canTransitionHandover,
  checkCompletion,
  checkReviewReadiness,
  checkStartReadiness,
  completeHandoverSchema,
  computeProgress,
  cancelHandoverSchema,
  createHandoverSchema,
  createTemplateSchema,
  isHandoverTerminal,
  listHandoversQuerySchema,
  participantSchema,
  updateHandoverSchema,
  type HandoverParticipantRole,
  type HandoverStatus,
  type Progress,
  type ProgressItem,
} from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { logActivity } from '../lib/audit.js';
import type { TenantInfo } from '../lib/context.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, pageArgs, paged, param, parse } from '../lib/http.js';
import { notify, uniqueIds } from '../lib/notify.js';
import { prisma, type Db, type Json } from '../lib/prisma.js';
import { requirePermission } from '../middleware/permission.js';
import { getHandoverForUser, participantIdsByRole, visibleHandoverWhere } from './access.js';

export type CreateHandoverInput = ReturnType<typeof createHandoverSchema.parse>;

const link = (t: TenantInfo, handoverId: string): string => `/app/o/${t.orgId}/transmissions/${handoverId}`;

async function assertActiveMembers(orgId: string, userIds: string[]): Promise<void> {
  const unique = [...new Set(userIds)];
  const count = await prisma.membership.count({
    where: { organizationId: orgId, status: 'ACTIVE', userId: { in: unique } },
  });
  if (count !== unique.length) {
    throw badRequest('Tous les participants doivent être des membres actifs de l’organisation.', 'INVALID_PARTICIPANT');
  }
}

function assertManage(t: TenantInfo, participantRoles: HandoverParticipantRole[]): void {
  if (!canManageHandover(t.roles, participantRoles)) {
    throw forbidden('Seul un responsable ou le superviseur de la transmission peut effectuer cette action.');
  }
}

export function handoverActions(t: TenantInfo, participantRoles: HandoverParticipantRole[], status: HandoverStatus) {
  const manage = canManageHandover(t.roles, participantRoles);
  const open = !isHandoverTerminal(status);
  return {
    update: manage && open,
    start: manage && status === 'DRAFT',
    submitReview: manage && status === 'IN_PROGRESS',
    reopen: manage && status === 'PENDING_REVIEW',
    complete: manage && (status === 'IN_PROGRESS' || status === 'PENDING_REVIEW'),
    cancel: manage && open,
    manageParticipants: manage && (status === 'DRAFT' || status === 'IN_PROGRESS'),
    addItem:
      canAddHandoverItem(t.roles, participantRoles) && (status === 'DRAFT' || status === 'IN_PROGRESS'),
    deleteItem: manage && status === 'DRAFT',
  };
}

async function progressMap(orgId: string, ids: string[]): Promise<Map<string, Progress>> {
  const rows = ids.length
    ? await prisma.handoverItem.findMany({
        where: { organizationId: orgId, handoverId: { in: ids } },
        select: { handoverId: true, status: true, isMandatory: true },
      })
    : [];
  const by = new Map<string, ProgressItem[]>();
  for (const r of rows) {
    const list = by.get(r.handoverId) ?? [];
    list.push({ status: r.status, isMandatory: r.isMandatory });
    by.set(r.handoverId, list);
  }
  return new Map(ids.map((id) => [id, computeProgress(by.get(id) ?? [])]));
}

/* ------------------------------------------------------------------ */
/* Services (also used by the demo seed)                               */
/* ------------------------------------------------------------------ */

export async function createHandover(t: TenantInfo, userId: string, input: CreateHandoverInput) {
  await assertActiveMembers(t.orgId, [...input.transmitterIds, ...input.successorIds, ...input.supervisorIds]);
  let templateItems: { title: string; description: string | null; category: string; isMandatory: boolean }[] = [];
  if (input.templateId) {
    const template = await prisma.handoverTemplate.findFirst({
      where: {
        id: input.templateId,
        isActive: true,
        OR: [{ organizationId: null }, { organizationId: t.orgId }],
      },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!template || (template.orgType && template.orgType !== t.orgType)) {
      throw badRequest('Modèle inconnu pour cette organisation.', 'INVALID_TEMPLATE');
    }
    templateItems = template.items;
  }
  const assigneeId = input.transmitterIds[0] ?? null;
  const handover = await prisma.$transaction(async (tx) => {
    const created = await tx.handover.create({
      data: {
        organizationId: t.orgId,
        title: input.title,
        description: input.description,
        reason: input.reason,
        priority: input.priority,
        templateId: input.templateId ?? null,
        startDate: input.startDate ?? null,
        deadline: input.deadline,
        createdById: userId,
      },
    });
    const rows: { userId: string; role: HandoverParticipantRole }[] = [
      ...input.transmitterIds.map((id) => ({ userId: id, role: 'TRANSMITTER' as const })),
      ...input.successorIds.map((id) => ({ userId: id, role: 'SUCCESSOR' as const })),
      ...input.supervisorIds.map((id) => ({ userId: id, role: 'SUPERVISOR' as const })),
    ];
    await tx.handoverParticipant.createMany({
      data: rows.map((r) => ({ organizationId: t.orgId, handoverId: created.id, ...r })),
    });
    if (templateItems.length > 0) {
      await tx.handoverItem.createMany({
        data: templateItems.map((item, position) => ({
          organizationId: t.orgId,
          handoverId: created.id,
          title: item.title,
          description: item.description,
          category: item.category,
          isMandatory: item.isMandatory,
          assigneeId,
          dueDate: input.deadline,
          position,
        })),
      });
    }
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.created',
      objectType: 'handover', objectId: created.id,
      metadata: { handoverId: created.id, title: created.title, itemsFromTemplate: templateItems.length },
    });
    await notify(
      tx,
      uniqueIds(rows.map((r) => r.userId), userId).map((id) => ({
        userId: id, organizationId: t.orgId, type: 'ASSIGNMENT' as const,
        title: 'Nouvelle transmission', body: `Vous participez à la transmission « ${created.title} ».`,
        link: link(t, created.id),
      })),
    );
    return created;
  });
  return handover;
}

async function moveStatus(
  db: Db, t: TenantInfo, id: string, from: HandoverStatus[], data: Prisma.HandoverUpdateManyMutationInput,
): Promise<void> {
  const result = await db.handover.updateMany({
    where: { id, organizationId: t.orgId, status: { in: from } },
    data,
  });
  if (result.count !== 1) throw conflict('L’état de la transmission a changé : actualisez la page.', 'STATE_CONFLICT');
}

export async function startHandover(t: TenantInfo, userId: string, id: string) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, id);
  assertManage(t, participantRoles);
  if (!canTransitionHandover(handover.status, 'IN_PROGRESS') || handover.status !== 'DRAFT') {
    throw conflict('Seul un brouillon peut être démarré.', 'INVALID_TRANSITION');
  }
  const [itemCount, parts, items] = await Promise.all([
    prisma.handoverItem.count({ where: { organizationId: t.orgId, handoverId: id } }),
    participantIdsByRole(prisma, t.orgId, id),
    prisma.handoverItem.findMany({
      where: { organizationId: t.orgId, handoverId: id, assigneeId: { not: null } },
      select: { assigneeId: true },
    }),
  ]);
  const problems = checkStartReadiness({
    itemCount, transmitterCount: parts.transmitters.length, successorCount: parts.successors.length,
  });
  if (problems.length > 0) throw conflict(problems.join(' '), 'NOT_READY', { problems });
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    await moveStatus(tx, t, id, ['DRAFT'], { status: 'IN_PROGRESS', startedAt: now, ...(handover.startDate ? {} : { startDate: now }) });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.started',
      objectType: 'handover', objectId: id, metadata: { handoverId: id },
    });
    const counts = new Map<string, number>();
    for (const i of items) if (i.assigneeId) counts.set(i.assigneeId, (counts.get(i.assigneeId) ?? 0) + 1);
    await notify(tx, [
      ...uniqueIds([...parts.successors, ...parts.supervisors], userId).map((uid) => ({
        userId: uid, organizationId: t.orgId, type: 'HANDOVER_STARTED' as const,
        title: 'Transmission démarrée', body: `« ${handover.title} » est en cours.`, link: link(t, id),
      })),
      ...[...counts].filter(([uid]) => uid !== userId).map(([uid, n]) => ({
        userId: uid, organizationId: t.orgId, type: 'ASSIGNMENT' as const,
        title: 'Éléments à transmettre', body: `${n} élément(s) vous sont assignés dans « ${handover.title} ».`,
        link: link(t, id), dedupeKey: `start:${id}:${uid}`,
      })),
    ]);
  });
  return { id, status: 'IN_PROGRESS' as const };
}

export async function submitHandoverForReview(t: TenantInfo, userId: string, id: string) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, id);
  assertManage(t, participantRoles);
  if (handover.status !== 'IN_PROGRESS') throw conflict('Transition impossible depuis cet état.', 'INVALID_TRANSITION');
  const items = await prisma.handoverItem.findMany({
    where: { organizationId: t.orgId, handoverId: id }, select: { status: true, isMandatory: true },
  });
  const problems = checkReviewReadiness(items);
  if (problems.length > 0) throw conflict(problems.join(' '), 'NOT_READY', { problems });
  const parts = await participantIdsByRole(prisma, t.orgId, id);
  await prisma.$transaction(async (tx) => {
    await moveStatus(tx, t, id, ['IN_PROGRESS'], { status: 'PENDING_REVIEW' });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.submitted_for_review',
      objectType: 'handover', objectId: id, metadata: { handoverId: id },
    });
    await notify(tx, uniqueIds([...parts.successors, ...parts.supervisors], userId).map((uid) => ({
      userId: uid, organizationId: t.orgId, type: 'HANDOVER_REVIEW' as const,
      title: 'Revue finale demandée', body: `« ${handover.title} » est prête pour la revue finale.`, link: link(t, id),
    })));
  });
  return { id, status: 'PENDING_REVIEW' as const };
}

export async function reopenHandover(t: TenantInfo, userId: string, id: string) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, id);
  assertManage(t, participantRoles);
  if (handover.status !== 'PENDING_REVIEW') throw conflict('Transition impossible depuis cet état.', 'INVALID_TRANSITION');
  await prisma.$transaction(async (tx) => {
    await moveStatus(tx, t, id, ['PENDING_REVIEW'], { status: 'IN_PROGRESS' });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.reopened',
      objectType: 'handover', objectId: id, metadata: { handoverId: id },
    });
  });
  return { id, status: 'IN_PROGRESS' as const };
}

export async function completeHandover(
  t: TenantInfo, userId: string, id: string, exception?: { reason: string },
) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, id);
  assertManage(t, participantRoles);
  if (!canTransitionHandover(handover.status, 'COMPLETED')) {
    throw conflict('Cette transmission ne peut pas être clôturée dans son état actuel.', 'INVALID_TRANSITION');
  }
  const items = await prisma.handoverItem.findMany({
    where: { organizationId: t.orgId, handoverId: id },
    select: { id: true, title: true, status: true, isMandatory: true },
  });
  const check = checkCompletion(items);
  const missing = items.filter((i) => i.isMandatory && i.status !== 'VALIDATED');
  if (!check.ok && !exception) {
    throw conflict(
      `${check.unvalidatedMandatory} élément(s) obligatoire(s) ne sont pas validés. Une exception justifiée est requise pour clôturer.`,
      'MANDATORY_ITEMS_NOT_VALIDATED',
      { unvalidatedMandatory: check.unvalidatedMandatory, items: missing.map((i) => ({ id: i.id, title: i.title, status: i.status })) },
    );
  }
  const parts = await participantIdsByRole(prisma, t.orgId, id);
  await prisma.$transaction(async (tx) => {
    await moveStatus(tx, t, id, ['IN_PROGRESS', 'PENDING_REVIEW'], { status: 'COMPLETED', completedAt: new Date() });
    if (!check.ok && exception) {
      await tx.handoverException.create({
        data: {
          organizationId: t.orgId, handoverId: id, recordedById: userId, reason: exception.reason,
          snapshot: { unvalidatedMandatory: missing.map((i) => ({ id: i.id, title: i.title, status: i.status })) } as Json,
        },
      });
    }
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.completed',
      objectType: 'handover', objectId: id,
      metadata: { handoverId: id, withException: !check.ok, unvalidatedMandatory: check.unvalidatedMandatory },
    });
    await notify(tx, uniqueIds(parts.all, userId).map((uid) => ({
      userId: uid, organizationId: t.orgId, type: 'HANDOVER_COMPLETED' as const,
      title: 'Transmission clôturée', body: `« ${handover.title} » est terminée.`, link: link(t, id),
    })));
  });
  return { id, status: 'COMPLETED' as const, withException: !check.ok };
}

export async function cancelHandover(t: TenantInfo, userId: string, id: string, reason?: string) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, id);
  assertManage(t, participantRoles);
  if (!canTransitionHandover(handover.status, 'CANCELLED')) {
    throw conflict('Cette transmission ne peut plus être annulée.', 'INVALID_TRANSITION');
  }
  const parts = await participantIdsByRole(prisma, t.orgId, id);
  await prisma.$transaction(async (tx) => {
    await moveStatus(tx, t, id, ['DRAFT', 'IN_PROGRESS', 'PENDING_REVIEW'], {
      status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason ?? null,
    });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'handover.cancelled',
      objectType: 'handover', objectId: id, metadata: { handoverId: id, reason: reason ?? null },
    });
    await notify(tx, uniqueIds(parts.all, userId).map((uid) => ({
      userId: uid, organizationId: t.orgId, type: 'HANDOVER_CANCELLED' as const,
      title: 'Transmission annulée', body: `« ${handover.title} » a été annulée.`, link: link(t, id),
    })));
  });
  return { id, status: 'CANCELLED' as const };
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

export function handoverRoutes(): Router {
  const router = Router();

  router.get(
    '/handovers',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const q = parse(listHandoversQuerySchema, req.query);
      const and: Prisma.HandoverWhereInput[] = [visibleHandoverWhere(t, user.id)];
      if (q.status) and.push({ status: q.status });
      if (q.priority) and.push({ priority: q.priority });
      if (q.participantId) and.push({ participants: { some: { userId: q.participantId } } });
      if (q.q) and.push({ title: { contains: q.q, mode: 'insensitive' } });
      if (q.deadlineFrom) and.push({ deadline: { gte: q.deadlineFrom } });
      if (q.deadlineTo) and.push({ deadline: { lte: q.deadlineTo } });
      const where: Prisma.HandoverWhereInput = { AND: and };
      const [rows, total] = await Promise.all([
        prisma.handover.findMany({
          where, orderBy: { updatedAt: 'desc' }, ...pageArgs(q.page, q.pageSize),
          include: { participants: { include: { user: { select: { id: true, name: true } } } } },
        }),
        prisma.handover.count({ where }),
      ]);
      const progress = await progressMap(t.orgId, rows.map((r) => r.id));
      res.json(
        paged(
          rows.map((r) => ({
            id: r.id, title: r.title, reason: r.reason, status: r.status, priority: r.priority,
            startDate: r.startDate, deadline: r.deadline, completedAt: r.completedAt,
            progress: progress.get(r.id),
            participants: r.participants.map((p) => ({ userId: p.userId, name: p.user.name, role: p.role })),
            myRoles: r.participants.filter((p) => p.userId === user.id).map((p) => p.role),
          })),
          total, q.page, q.pageSize,
        ),
      );
    }),
  );

  router.post(
    '/handovers',
    requirePermission('handover.create'),
    h(async (req, res) => {
      const handover = await createHandover(getTenant(res), getAuth(res).user.id, parse(createHandoverSchema, req.body));
      res.status(201).json({ id: handover.id, status: handover.status });
    }),
  );

  router.get(
    '/handovers/:id',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      const [participants, progress, exceptions, creator, template] = await Promise.all([
        prisma.handoverParticipant.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id },
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: 'asc' },
        }),
        progressMap(t.orgId, [handover.id]),
        prisma.handoverException.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id },
          include: { recordedBy: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.user.findUnique({ where: { id: handover.createdById }, select: { id: true, name: true } }),
        handover.templateId
          ? prisma.handoverTemplate.findUnique({ where: { id: handover.templateId }, select: { id: true, name: true } })
          : Promise.resolve(null),
      ]);
      res.json({
        id: handover.id, title: handover.title, description: handover.description,
        reason: handover.reason, status: handover.status, priority: handover.priority,
        startDate: handover.startDate, deadline: handover.deadline, startedAt: handover.startedAt,
        completedAt: handover.completedAt, cancelledAt: handover.cancelledAt, cancelReason: handover.cancelReason,
        createdAt: handover.createdAt, createdBy: creator, template,
        participants: participants.map((p) => ({ id: p.id, userId: p.userId, name: p.user.name, email: p.user.email, role: p.role })),
        progress: progress.get(handover.id),
        exceptions: exceptions.map((e) => ({ id: e.id, reason: e.reason, createdAt: e.createdAt, recordedBy: e.recordedBy })),
        myParticipantRoles: participantRoles,
        allowedActions: handoverActions(t, participantRoles, handover.status),
      });
    }),
  );

  router.patch(
    '/handovers/:id',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const input = parse(updateHandoverSchema, req.body);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      assertManage(t, participantRoles);
      if (isHandoverTerminal(handover.status)) throw conflict('Transmission terminée : modification impossible.', 'HANDOVER_LOCKED');
      const startDate = input.startDate === undefined ? handover.startDate : input.startDate;
      const deadline = input.deadline ?? handover.deadline;
      if (startDate && deadline < startDate) throw badRequest('L’échéance doit suivre la date de début.', 'INVALID_DATES');
      await prisma.$transaction(async (tx) => {
        await tx.handover.update({ where: { id: handover.id }, data: input });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'handover.updated',
          objectType: 'handover', objectId: handover.id,
          metadata: { handoverId: handover.id, fields: Object.keys(input) },
        });
      });
      res.json({ id: handover.id });
    }),
  );

  router.post('/handovers/:id/start', h(async (req, res) => {
    res.json(await startHandover(getTenant(res), getAuth(res).user.id, param(req, 'id')));
  }));
  router.post('/handovers/:id/submit-review', h(async (req, res) => {
    res.json(await submitHandoverForReview(getTenant(res), getAuth(res).user.id, param(req, 'id')));
  }));
  router.post('/handovers/:id/reopen', h(async (req, res) => {
    res.json(await reopenHandover(getTenant(res), getAuth(res).user.id, param(req, 'id')));
  }));
  router.post('/handovers/:id/complete', h(async (req, res) => {
    const input = parse(completeHandoverSchema, req.body ?? {});
    res.json(await completeHandover(getTenant(res), getAuth(res).user.id, param(req, 'id'), input.exception));
  }));
  router.post('/handovers/:id/cancel', h(async (req, res) => {
    const input = parse(cancelHandoverSchema, req.body ?? {});
    res.json(await cancelHandover(getTenant(res), getAuth(res).user.id, param(req, 'id'), input.reason));
  }));

  /* ---------------- participants ---------------- */
  router.post(
    '/handovers/:id/participants',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const input = parse(participantSchema, req.body);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      assertManage(t, participantRoles);
      if (!handoverActions(t, participantRoles, handover.status).manageParticipants) {
        throw conflict('Les participants ne peuvent plus être modifiés.', 'HANDOVER_LOCKED');
      }
      await assertActiveMembers(t.orgId, [input.userId]);
      const existing = await prisma.handoverParticipant.findMany({
        where: { organizationId: t.orgId, handoverId: handover.id, userId: input.userId },
      });
      const roles = existing.map((p) => p.role);
      if (roles.includes(input.role)) throw conflict('Cette personne a déjà ce rôle.', 'ALREADY_PARTICIPANT');
      if (
        (input.role === 'TRANSMITTER' && roles.includes('SUCCESSOR')) ||
        (input.role === 'SUCCESSOR' && roles.includes('TRANSMITTER'))
      ) {
        throw conflict('Une même personne ne peut pas être transmetteur et successeur.', 'ROLE_CONFLICT');
      }
      const created = await prisma.$transaction(async (tx) => {
        const p = await tx.handoverParticipant.create({
          data: { organizationId: t.orgId, handoverId: handover.id, userId: input.userId, role: input.role },
        });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'handover.participant_added',
          objectType: 'handover', objectId: handover.id,
          metadata: { handoverId: handover.id, userId: input.userId, role: input.role },
        });
        await notify(tx, uniqueIds([input.userId], user.id).map((uid) => ({
          userId: uid, organizationId: t.orgId, type: 'ASSIGNMENT' as const,
          title: 'Nouvelle transmission', body: `Vous participez à « ${handover.title} » (${input.role}).`,
          link: link(t, handover.id), dedupeKey: `participant:${handover.id}:${uid}:${input.role}`,
        })));
        return p;
      });
      res.status(201).json({ id: created.id });
    }),
  );

  router.delete(
    '/handovers/:id/participants/:participantId',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      assertManage(t, participantRoles);
      if (!handoverActions(t, participantRoles, handover.status).manageParticipants) {
        throw conflict('Les participants ne peuvent plus être modifiés.', 'HANDOVER_LOCKED');
      }
      const target = await prisma.handoverParticipant.findFirst({
        where: { id: param(req, 'participantId'), handoverId: handover.id, organizationId: t.orgId },
      });
      if (!target) throw notFound();
      if (handover.status === 'IN_PROGRESS') {
        const same = await prisma.handoverParticipant.count({
          where: { organizationId: t.orgId, handoverId: handover.id, role: target.role, id: { not: target.id } },
        });
        if (same === 0 && target.role !== 'SUPERVISOR') {
          throw conflict('Une transmission en cours doit conserver au moins un transmetteur et un successeur.', 'LAST_PARTICIPANT');
        }
      }
      if (target.role === 'TRANSMITTER') {
        const owned = await prisma.handoverItem.count({
          where: { organizationId: t.orgId, handoverId: handover.id, assigneeId: target.userId, status: { not: 'VALIDATED' } },
        });
        if (owned > 0) throw conflict('Réassignez d’abord les éléments de ce transmetteur.', 'PARTICIPANT_HAS_ITEMS');
      }
      await prisma.$transaction(async (tx) => {
        await tx.handoverParticipant.delete({ where: { id: target.id } });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'handover.participant_removed',
          objectType: 'handover', objectId: handover.id,
          metadata: { handoverId: handover.id, userId: target.userId, role: target.role },
        });
      });
      res.json({ ok: true });
    }),
  );

  /* ---------------- history ---------------- */
  router.get(
    '/handovers/:id/history',
    h(async (req, res) => {
      const t = getTenant(res);
      const { handover } = await getHandoverForUser(t, getAuth(res).user.id, param(req, 'id'));
      const [events, activities] = await Promise.all([
        prisma.handoverItemEvent.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id },
          include: { actor: { select: { name: true } }, item: { select: { title: true } } },
        }),
        prisma.activityLog.findMany({
          where: { organizationId: t.orgId, objectType: 'handover', objectId: handover.id },
          include: { actor: { select: { name: true } } },
        }),
      ]);
      const timeline = [
        ...events.map((e) => ({
          at: e.createdAt, scope: 'item' as const, actor: e.actor.name, itemTitle: e.item.title,
          from: e.fromStatus, to: e.toStatus, comment: e.comment, action: `item.${e.toStatus.toLowerCase()}`,
        })),
        ...activities.map((a) => ({
          at: a.createdAt, scope: 'handover' as const, actor: a.actor?.name ?? null, itemTitle: null,
          from: null, to: null, comment: null, action: a.action,
        })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());
      res.json({ items: timeline });
    }),
  );

  /* ---------------- templates ---------------- */
  router.get(
    '/templates',
    h(async (_req, res) => {
      const t = getTenant(res);
      const rows = await prisma.handoverTemplate.findMany({
        where: {
          isActive: true,
          OR: [{ organizationId: t.orgId }, { organizationId: null, OR: [{ orgType: t.orgType }, { orgType: null }] }],
        },
        include: { _count: { select: { items: true } } },
        orderBy: { createdAt: 'asc' },
      });
      res.json({
        items: rows.map((r) => ({
          id: r.id, name: r.name, description: r.description, itemCount: r._count.items, isGlobal: r.organizationId === null,
        })),
      });
    }),
  );

  router.post(
    '/templates',
    requirePermission('template.manage'),
    h(async (req, res) => {
      const t = getTenant(res);
      const input = parse(createTemplateSchema, req.body);
      const template = await prisma.$transaction(async (tx) => {
        const created = await tx.handoverTemplate.create({
          data: {
            organizationId: t.orgId, name: input.name, description: input.description ?? null, orgType: t.orgType,
            items: {
              create: input.items.map((item, position) => ({
                title: item.title, description: item.description ?? null, category: item.category,
                isMandatory: item.isMandatory, position,
              })),
            },
          },
        });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: getAuth(res).user.id, action: 'template.created',
          objectType: 'template', objectId: created.id, metadata: { name: created.name },
        });
        return created;
      });
      res.status(201).json({ id: template.id, name: template.name });
    }),
  );

  return router;
}
