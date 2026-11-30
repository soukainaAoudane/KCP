import {
  ITEM_EDITABLE_STATUSES,
  allowedItemTransitions,
  authorizeItemTransition,
  canAddHandoverItem,
  canManageHandover,
  commentSchema,
  createItemSchema,
  isHandoverTerminal,
  isOverdue,
  isTransmitterSide,
  listItemsQuerySchema,
  transitionSchema,
  updateItemSchema,
  type CommentKind,
  type HandoverParticipantRole,
  type HandoverStatus,
  type ItemStatus,
} from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { logActivity } from '../lib/audit.js';
import type { TenantInfo } from '../lib/context.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, pageArgs, paged, param, parse } from '../lib/http.js';
import { notify, uniqueIds } from '../lib/notify.js';
import { prisma } from '../lib/prisma.js';
import {
  actorFor,
  getHandoverForUser,
  getItemForUser,
  participantIdsByRole,
  readableEntryWhere,
  visibleHandoverWhere,
} from './access.js';

type UpdateItemInput = ReturnType<typeof updateItemSchema.parse>;
type CreateItemInput = ReturnType<typeof createItemSchema.parse>;

const itemInclude = {
  assignee: { select: { id: true, name: true } },
  knowledgeEntry: { select: { id: true, title: true } },
  _count: { select: { attachments: true, comments: true } },
} as const;

interface ItemRow {
  id: string; handoverId: string; title: string; description: string | null; category: string;
  isMandatory: boolean; status: ItemStatus; blockedReason: string | null; assigneeId: string | null;
  dueDate: Date | null; content: string | null; knowledgeEntryId: string | null;
  submittedAt: Date | null; submittedById: string | null; validatedAt: Date | null;
  validatedById: string | null; position: number;
  assignee: { id: string; name: string } | null;
  knowledgeEntry: { id: string; title: string } | null;
  _count: { attachments: number; comments: number };
}

interface ItemCtx {
  t: TenantInfo;
  userId: string;
  participantRoles: HandoverParticipantRole[];
  handoverStatus: HandoverStatus;
}

const link = (t: TenantInfo, handoverId: string): string => `/app/o/${t.orgId}/transmissions/${handoverId}`;

/** Item shaped for the UI, including what THIS user may do (computed by the same shared rules the server enforces). */
export function itemDto(item: ItemRow, ctx: ItemCtx, now = new Date()) {
  const actor = actorFor(ctx.t, ctx.userId, ctx.participantRoles, item);
  const manage = canManageHandover(ctx.t.roles, ctx.participantRoles);
  const open = ['DRAFT', 'IN_PROGRESS'].includes(ctx.handoverStatus);
  return {
    id: item.id, handoverId: item.handoverId, title: item.title, description: item.description,
    category: item.category, isMandatory: item.isMandatory, status: item.status,
    blockedReason: item.blockedReason, assignee: item.assignee, dueDate: item.dueDate,
    overdue: isOverdue(item.dueDate, item.status, now) && !isHandoverTerminal(ctx.handoverStatus),
    content: item.content, knowledgeEntry: item.knowledgeEntry,
    attachmentCount: item._count.attachments, commentCount: item._count.comments,
    submittedAt: item.submittedAt, validatedAt: item.validatedAt, position: item.position,
    allowedTransitions: allowedItemTransitions({ from: item.status, actor, handoverStatus: ctx.handoverStatus }),
    canEditContent:
      open && ITEM_EDITABLE_STATUSES.includes(item.status) && (isTransmitterSide(actor) || manage),
    canEditStructure: manage && !isHandoverTerminal(ctx.handoverStatus) && item.status !== 'VALIDATED',
  };
}

async function assertAssignee(t: TenantInfo, handoverId: string, assigneeId: string): Promise<void> {
  const p = await prisma.handoverParticipant.findFirst({
    where: { organizationId: t.orgId, handoverId, userId: assigneeId, role: 'TRANSMITTER' },
  });
  if (!p) throw badRequest('La personne assignée doit être un transmetteur de cette transmission.', 'INVALID_ASSIGNEE');
}

async function assertReadableEntry(t: TenantInfo, userId: string, entryId: string): Promise<void> {
  const entry = await prisma.knowledgeEntry.findFirst({
    where: { AND: [{ id: entryId, archivedAt: null }, readableEntryWhere(t, userId)] },
    select: { id: true },
  });
  if (!entry) throw badRequest('Fiche de connaissance introuvable.', 'INVALID_KNOWLEDGE_ENTRY');
}

/* ------------------------------------------------------------------ */
/* Services (also used by the demo seed)                               */
/* ------------------------------------------------------------------ */

export async function createItem(t: TenantInfo, userId: string, handoverId: string, input: CreateItemInput) {
  const { handover, participantRoles } = await getHandoverForUser(t, userId, handoverId);
  if (!canAddHandoverItem(t.roles, participantRoles)) throw forbidden();
  if (!['DRAFT', 'IN_PROGRESS'].includes(handover.status)) {
    throw conflict('Impossible d’ajouter un élément dans cet état.', 'HANDOVER_LOCKED');
  }
  if (input.assigneeId) await assertAssignee(t, handoverId, input.assigneeId);
  if (input.knowledgeEntryId) await assertReadableEntry(t, userId, input.knowledgeEntryId);
  const last = await prisma.handoverItem.aggregate({
    where: { organizationId: t.orgId, handoverId }, _max: { position: true },
  });
  return prisma.$transaction(async (tx) => {
    const item = await tx.handoverItem.create({
      data: {
        organizationId: t.orgId, handoverId, title: input.title, description: input.description ?? null,
        category: input.category, isMandatory: input.isMandatory, assigneeId: input.assigneeId ?? null,
        dueDate: input.dueDate ?? handover.deadline, knowledgeEntryId: input.knowledgeEntryId ?? null,
        position: (last._max.position ?? -1) + 1,
      },
      include: itemInclude,
    });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'item.created', objectType: 'item', objectId: item.id,
      metadata: { handoverId, title: item.title },
    });
    if (handover.status === 'IN_PROGRESS' && item.assigneeId && item.assigneeId !== userId) {
      await notify(tx, [{
        userId: item.assigneeId, organizationId: t.orgId, type: 'ASSIGNMENT',
        title: 'Nouvel élément à transmettre', body: `« ${item.title} » vous est assigné.`,
        link: link(t, handoverId), dedupeKey: `assign:${item.id}:${item.assigneeId}`,
      }]);
    }
    return { item, handover, participantRoles };
  });
}

export async function updateItem(t: TenantInfo, userId: string, itemId: string, input: UpdateItemInput) {
  const { item, handover, participantRoles } = await getItemForUser(t, userId, itemId);
  if (isHandoverTerminal(handover.status)) throw conflict('Transmission terminée : modification impossible.', 'HANDOVER_LOCKED');
  const actor = actorFor(t, userId, participantRoles, item);
  const manage = canManageHandover(t.roles, participantRoles);
  const touchesStructure = (['title', 'description', 'category', 'isMandatory', 'assigneeId', 'dueDate'] as const)
    .some((key) => input[key] !== undefined);
  const touchesContent = input.content !== undefined || input.knowledgeEntryId !== undefined;

  if (touchesStructure) {
    if (!manage) throw forbidden('Seul un responsable ou le superviseur peut modifier la structure de l’élément.');
    if (item.status === 'VALIDATED') throw conflict('Élément validé : modification impossible.', 'ITEM_LOCKED');
  }
  if (touchesContent) {
    const allowed =
      (isTransmitterSide(actor) || manage) &&
      ITEM_EDITABLE_STATUSES.includes(item.status) &&
      ['DRAFT', 'IN_PROGRESS'].includes(handover.status);
    if (!allowed) {
      throw conflict('Le contenu ne peut plus être modifié (élément soumis, validé ou transmission non en cours).', 'ITEM_LOCKED');
    }
  }
  if (input.assigneeId) await assertAssignee(t, handover.id, input.assigneeId);
  if (input.knowledgeEntryId) await assertReadableEntry(t, userId, input.knowledgeEntryId);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.handoverItem.update({
      where: { id: item.id },
      data: input,
      include: itemInclude,
    });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'item.updated', objectType: 'item', objectId: item.id,
      metadata: { handoverId: handover.id, fields: Object.keys(input) },
    });
    if (
      input.assigneeId && input.assigneeId !== item.assigneeId && input.assigneeId !== userId &&
      handover.status === 'IN_PROGRESS'
    ) {
      await notify(tx, [{
        userId: input.assigneeId, organizationId: t.orgId, type: 'ASSIGNMENT',
        title: 'Élément assigné', body: `« ${updated.title} » vous est assigné.`,
        link: link(t, handover.id), dedupeKey: `assign:${item.id}:${input.assigneeId}`,
      }]);
    }
    return { item: updated, handover, participantRoles };
  });
}

export async function transitionItem(
  t: TenantInfo,
  userId: string,
  itemId: string,
  input: { to: ItemStatus; comment?: string | undefined; blockedReason?: string | undefined },
) {
  const { item, handover, participantRoles } = await getItemForUser(t, userId, itemId);
  const attachmentCount = await prisma.attachment.count({
    where: { organizationId: t.orgId, handoverItemId: item.id },
  });
  const decision = authorizeItemTransition({
    from: item.status,
    to: input.to,
    actor: actorFor(t, userId, participantRoles, item),
    handoverStatus: handover.status,
    comment: input.comment,
    blockedReason: input.blockedReason,
    hasSubmissionMaterial: !!item.content?.trim() || !!item.knowledgeEntryId || attachmentCount > 0,
  });
  if (!decision.ok) {
    const status =
      decision.code === 'FORBIDDEN' || decision.code === 'SELF_VALIDATION' ? 403
      : decision.code === 'INVALID_TRANSITION' || decision.code === 'HANDOVER_NOT_ACTIVE' ? 409
      : 422;
    throw new AppError(status, decision.code, decision.message);
  }

  const from = item.status;
  const to = input.to;
  const now = new Date();
  const commentText = input.comment?.trim() || undefined;
  const parts = await participantIdsByRole(prisma, t.orgId, handover.id);

  await prisma.$transaction(async (tx) => {
    // Optimistic concurrency: only succeeds if nobody changed the status in the meantime.
    const result = await tx.handoverItem.updateMany({
      where: { id: item.id, organizationId: t.orgId, status: from },
      data: {
        status: to,
        ...(to === 'IN_PROGRESS' ? { blockedReason: null } : {}),
        ...(to === 'SUBMITTED' ? { submittedAt: now, submittedById: userId, blockedReason: null } : {}),
        ...(to === 'VALIDATED' ? { validatedAt: now, validatedById: userId } : {}),
        ...(to === 'BLOCKED' ? { blockedReason: input.blockedReason?.trim() ?? null } : {}),
      },
    });
    if (result.count !== 1) throw conflict('L’élément a été modifié entre-temps : actualisez la page.', 'STATE_CONFLICT');

    await tx.handoverItemEvent.create({
      data: {
        organizationId: t.orgId, handoverId: handover.id, itemId: item.id, actorId: userId,
        fromStatus: from, toStatus: to, comment: commentText ?? input.blockedReason?.trim() ?? null,
      },
    });
    if (commentText) {
      const kind: CommentKind =
        to === 'NEEDS_CLARIFICATION' ? 'CLARIFICATION_REQUEST'
        : from === 'NEEDS_CLARIFICATION' && to === 'SUBMITTED' ? 'RESPONSE'
        : 'COMMENT';
      await tx.comment.create({
        data: { organizationId: t.orgId, itemId: item.id, authorId: userId, kind, body: commentText },
      });
    }
    // A clarification during the final review sends the handover back to "in progress".
    if (to === 'NEEDS_CLARIFICATION' && handover.status === 'PENDING_REVIEW') {
      await tx.handover.updateMany({
        where: { id: handover.id, organizationId: t.orgId, status: 'PENDING_REVIEW' },
        data: { status: 'IN_PROGRESS' },
      });
    }
    const action =
      to === 'SUBMITTED' ? (from === 'NEEDS_CLARIFICATION' ? 'item.resubmitted' : 'item.submitted')
      : to === 'NEEDS_CLARIFICATION' ? 'item.clarification_requested'
      : to === 'VALIDATED' ? 'item.validated'
      : to === 'BLOCKED' ? 'item.blocked'
      : from === 'BLOCKED' ? 'item.unblocked'
      : 'item.started';
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action, objectType: 'item', objectId: item.id,
      metadata: { handoverId: handover.id, title: item.title, from, to },
    });

    const reviewers = uniqueIds([...parts.successors, ...parts.supervisors], userId);
    const transmitters = uniqueIds([...parts.transmitters, item.assigneeId, item.submittedById], userId);
    const base = { organizationId: t.orgId, link: link(t, handover.id) };
    if (to === 'SUBMITTED') {
      const type = from === 'NEEDS_CLARIFICATION' ? ('CLARIFICATION_RESPONDED' as const) : ('ITEM_SUBMITTED' as const);
      await notify(tx, reviewers.map((uid) => ({
        ...base, userId: uid, type,
        title: type === 'ITEM_SUBMITTED' ? 'Élément soumis' : 'Réponse à votre clarification',
        body: `« ${item.title} » attend votre revue.`,
      })));
    } else if (to === 'NEEDS_CLARIFICATION') {
      await notify(tx, transmitters.map((uid) => ({
        ...base, userId: uid, type: 'CLARIFICATION_REQUESTED' as const,
        title: 'Clarification demandée', body: `Précisions attendues sur « ${item.title} ».`,
      })));
    } else if (to === 'VALIDATED') {
      await notify(tx, transmitters.map((uid) => ({
        ...base, userId: uid, type: 'ITEM_VALIDATED' as const,
        title: 'Élément validé', body: `« ${item.title} » a été validé.`,
      })));
    }
  });

  const fresh = await prisma.handoverItem.findFirst({
    where: { id: item.id, organizationId: t.orgId }, include: itemInclude,
  });
  if (!fresh) throw notFound();
  const current = await prisma.handover.findFirst({ where: { id: handover.id, organizationId: t.orgId } });
  return { item: fresh, handover: current ?? handover, participantRoles };
}

export async function addComment(t: TenantInfo, userId: string, itemId: string, body: string) {
  const { item, handover } = await getItemForUser(t, userId, itemId);
  if (isHandoverTerminal(handover.status)) throw conflict('Transmission terminée : commentaires fermés.', 'HANDOVER_LOCKED');
  const parts = await participantIdsByRole(prisma, t.orgId, handover.id);
  return prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { organizationId: t.orgId, itemId: item.id, authorId: userId, kind: 'COMMENT', body },
      include: { author: { select: { id: true, name: true } } },
    });
    await logActivity(tx, {
      organizationId: t.orgId, actorId: userId, action: 'comment.added', objectType: 'item', objectId: item.id,
      metadata: { handoverId: handover.id },
    });
    await notify(tx, uniqueIds(parts.all, userId).map((uid) => ({
      userId: uid, organizationId: t.orgId, type: 'COMMENT_ADDED' as const,
      title: 'Nouveau commentaire', body: `Commentaire sur « ${item.title} ».`, link: link(t, handover.id),
    })));
    return comment;
  });
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

export function itemRoutes(): Router {
  const router = Router();

  router.get(
    '/handovers/:id/items',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      const rows = await prisma.handoverItem.findMany({
        where: { organizationId: t.orgId, handoverId: handover.id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        include: itemInclude,
      });
      const ctx = { t, userId: user.id, participantRoles, handoverStatus: handover.status };
      res.json({ items: rows.map((r) => itemDto(r, ctx)) });
    }),
  );

  router.post(
    '/handovers/:id/items',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { item, handover, participantRoles } = await createItem(
        t, user.id, param(req, 'id'), parse(createItemSchema, req.body),
      );
      res.status(201).json(itemDto(item, { t, userId: user.id, participantRoles, handoverStatus: handover.status }));
    }),
  );

  /** Cross-handover checklist (filters: status, assignee, category, handover, due date, overdue). */
  router.get(
    '/items',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const q = parse(listItemsQuerySchema, req.query);
      const and: Prisma.HandoverItemWhereInput[] = [
        { organizationId: t.orgId, handover: visibleHandoverWhere(t, user.id) },
      ];
      if (q.status) and.push({ status: q.status });
      if (q.assigneeId) and.push({ assigneeId: q.assigneeId });
      if (q.category) and.push({ category: q.category });
      if (q.handoverId) and.push({ handoverId: q.handoverId });
      if (q.dueBefore) and.push({ dueDate: { lte: q.dueBefore } });
      if (q.overdue) and.push({ dueDate: { lt: new Date() }, status: { not: 'VALIDATED' }, handover: { status: { in: ['IN_PROGRESS', 'PENDING_REVIEW'] } } });
      const where: Prisma.HandoverItemWhereInput = { AND: and };
      const [rows, total] = await Promise.all([
        prisma.handoverItem.findMany({
          where, orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }], ...pageArgs(q.page, q.pageSize),
          include: { ...itemInclude, handover: { select: { id: true, title: true, status: true } } },
        }),
        prisma.handoverItem.count({ where }),
      ]);
      const handoverIds = [...new Set(rows.map((r) => r.handoverId))];
      const mine = handoverIds.length
        ? await prisma.handoverParticipant.findMany({
            where: { organizationId: t.orgId, userId: user.id, handoverId: { in: handoverIds } },
            select: { handoverId: true, role: true },
          })
        : [];
      res.json(
        paged(
          rows.map((r) => ({
            ...itemDto(r, {
              t, userId: user.id, handoverStatus: r.handover.status,
              participantRoles: mine.filter((m) => m.handoverId === r.handoverId).map((m) => m.role),
            }),
            handover: r.handover,
          })),
          total, q.page, q.pageSize,
        ),
      );
    }),
  );

  router.get(
    '/items/:itemId',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { item, handover, participantRoles } = await getItemForUser(t, user.id, param(req, 'itemId'));
      const [row, comments, attachments, events] = await Promise.all([
        prisma.handoverItem.findFirst({ where: { id: item.id, organizationId: t.orgId }, include: itemInclude }),
        prisma.comment.findMany({
          where: { itemId: item.id, organizationId: t.orgId }, orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, name: true } } },
        }),
        prisma.attachment.findMany({
          where: { handoverItemId: item.id, organizationId: t.orgId }, orderBy: { createdAt: 'asc' },
          select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true, uploadedById: true },
        }),
        prisma.handoverItemEvent.findMany({
          where: { itemId: item.id, organizationId: t.orgId }, orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, name: true } } },
        }),
      ]);
      if (!row) throw notFound();
      res.json({
        ...itemDto(row, { t, userId: user.id, participantRoles, handoverStatus: handover.status }),
        comments: comments.map((c) => ({ id: c.id, kind: c.kind, body: c.body, createdAt: c.createdAt, author: c.author })),
        attachments: attachments.map((a) => ({ ...a, canDelete: a.uploadedById === user.id })),
        events: events.map((e) => ({
          id: e.id, from: e.fromStatus, to: e.toStatus, comment: e.comment, createdAt: e.createdAt, actor: e.actor,
        })),
      });
    }),
  );

  router.patch(
    '/items/:itemId',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { item, handover, participantRoles } = await updateItem(
        t, user.id, param(req, 'itemId'), parse(updateItemSchema, req.body),
      );
      res.json(itemDto(item, { t, userId: user.id, participantRoles, handoverStatus: handover.status }));
    }),
  );

  router.delete(
    '/items/:itemId',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { item, handover, participantRoles } = await getItemForUser(t, user.id, param(req, 'itemId'));
      if (!canManageHandover(t.roles, participantRoles)) throw forbidden();
      if (handover.status !== 'DRAFT') throw conflict('Seuls les éléments d’un brouillon peuvent être supprimés.', 'HANDOVER_LOCKED');
      const [attachments, comments, events] = await Promise.all([
        prisma.attachment.count({ where: { organizationId: t.orgId, handoverItemId: item.id } }),
        prisma.comment.count({ where: { organizationId: t.orgId, itemId: item.id } }),
        prisma.handoverItemEvent.count({ where: { organizationId: t.orgId, itemId: item.id } }),
      ]);
      if (attachments + comments + events > 0) {
        throw conflict('Cet élément possède déjà un historique ou des pièces jointes.', 'ITEM_HAS_HISTORY');
      }
      await prisma.$transaction(async (tx) => {
        await tx.handoverItem.delete({ where: { id: item.id } });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'item.deleted', objectType: 'item', objectId: item.id,
          metadata: { handoverId: handover.id, title: item.title },
        });
      });
      res.json({ ok: true });
    }),
  );

  router.post(
    '/items/:itemId/transition',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { item, handover, participantRoles } = await transitionItem(
        t, user.id, param(req, 'itemId'), parse(transitionSchema, req.body),
      );
      res.json(itemDto(item, { t, userId: user.id, participantRoles, handoverStatus: handover.status }));
    }),
  );

  router.get(
    '/items/:itemId/comments',
    h(async (req, res) => {
      const t = getTenant(res);
      const { item } = await getItemForUser(t, getAuth(res).user.id, param(req, 'itemId'));
      const rows = await prisma.comment.findMany({
        where: { itemId: item.id, organizationId: t.orgId }, orderBy: { createdAt: 'asc' },
        include: { author: { select: { id: true, name: true } } },
      });
      res.json({ items: rows.map((c) => ({ id: c.id, kind: c.kind, body: c.body, createdAt: c.createdAt, author: c.author })) });
    }),
  );

  router.post(
    '/items/:itemId/comments',
    h(async (req, res) => {
      const { body } = parse(commentSchema, req.body);
      const c = await addComment(getTenant(res), getAuth(res).user.id, param(req, 'itemId'), body);
      res.status(201).json({ id: c.id, kind: c.kind, body: c.body, createdAt: c.createdAt, author: c.author });
    }),
  );

  return router;
}
