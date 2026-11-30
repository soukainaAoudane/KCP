import { canViewReport, computeProgress, isManager } from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { logActivity } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, param } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { getHandoverForUser, readableEntryWhere, visibleHandoverWhere } from './access.js';

const DAY = 86_400_000;
const ACTIVE = ['IN_PROGRESS', 'PENDING_REVIEW'] as const;
const OPEN_ITEM = ['TO_TRANSMIT', 'IN_PROGRESS', 'NEEDS_CLARIFICATION', 'BLOCKED'] as const;

/** Organization dashboard: every figure comes from database records visible to the current user. */
export function dashboardRoutes(): Router {
  const router = Router();

  router.get(
    '/dashboard',
    h(async (_req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const now = new Date();
      const hv = visibleHandoverWhere(t, user.id);
      const itemScope: Prisma.HandoverItemWhereInput = { organizationId: t.orgId, handover: hv };
      const activeItemScope: Prisma.HandoverItemWhereInput = { ...itemScope, handover: { AND: [hv, { status: { in: [...ACTIVE] } }] } };

      const visibleIds = (
        await prisma.handover.findMany({ where: hv, select: { id: true }, take: 50, orderBy: { updatedAt: 'desc' } })
      ).map((x) => x.id);
      const activityWhere: Prisma.ActivityLogWhereInput = isManager(t.roles)
        ? { organizationId: t.orgId }
        : {
            organizationId: t.orgId,
            OR: [
              { actorId: user.id },
              ...visibleIds.map((id) => ({ metadata: { path: ['handoverId'], equals: id } })),
            ],
          };

      const [
        activeHandovers, draftHandovers, pendingReviewHandovers, completedHandovers,
        awaitingReview, overdueCount, overdueItems, upcomingHandovers, upcomingItems,
        statusGroups, recentActivity, knowledgeCount, archivedKnowledge,
      ] = await Promise.all([
        prisma.handover.count({ where: { AND: [hv, { status: { in: [...ACTIVE] } }] } }),
        prisma.handover.count({ where: { AND: [hv, { status: 'DRAFT' }] } }),
        prisma.handover.count({ where: { AND: [hv, { status: 'PENDING_REVIEW' }] } }),
        prisma.handover.count({ where: { AND: [hv, { status: 'COMPLETED' }] } }),
        prisma.handoverItem.count({ where: { ...activeItemScope, status: 'SUBMITTED' } }),
        prisma.handoverItem.count({ where: { ...activeItemScope, dueDate: { lt: now }, status: { not: 'VALIDATED' } } }),
        prisma.handoverItem.findMany({
          where: { ...activeItemScope, dueDate: { lt: now }, status: { not: 'VALIDATED' } },
          orderBy: { dueDate: 'asc' }, take: 10,
          include: { assignee: { select: { id: true, name: true } }, handover: { select: { id: true, title: true } } },
        }),
        prisma.handover.findMany({
          where: { AND: [hv, { status: { in: [...ACTIVE] } }, { deadline: { gte: now, lte: new Date(now.getTime() + 14 * DAY) } }] },
          orderBy: { deadline: 'asc' }, take: 10, select: { id: true, title: true, deadline: true, priority: true },
        }),
        prisma.handoverItem.findMany({
          where: { ...activeItemScope, status: { not: 'VALIDATED' }, dueDate: { gte: now, lte: new Date(now.getTime() + 7 * DAY) } },
          orderBy: { dueDate: 'asc' }, take: 10,
          include: { assignee: { select: { id: true, name: true } }, handover: { select: { id: true, title: true } } },
        }),
        prisma.handoverItem.groupBy({ by: ['status'], where: activeItemScope, _count: { _all: true } }),
        prisma.activityLog.findMany({
          where: activityWhere, orderBy: { createdAt: 'desc' }, take: 15,
          include: { actor: { select: { id: true, name: true } } },
        }),
        prisma.knowledgeEntry.count({ where: { AND: [readableEntryWhere(t, user.id), { archivedAt: null }] } }),
        isManager(t.roles)
          ? prisma.knowledgeEntry.count({ where: { organizationId: t.orgId, archivedAt: { not: null } } })
          : Promise.resolve(null),
      ]);

      res.json({
        generatedAt: now,
        counters: {
          activeHandovers, draftHandovers, pendingReviewHandovers, completedHandovers,
          itemsAwaitingReview: awaitingReview, overdueItems: overdueCount,
          knowledgeEntries: knowledgeCount, archivedKnowledgeEntries: archivedKnowledge,
        },
        itemsByStatus: Object.fromEntries(statusGroups.map((g) => [g.status, g._count._all])),
        overdueItems: overdueItems.map((i) => ({
          id: i.id, title: i.title, dueDate: i.dueDate, status: i.status, assignee: i.assignee, handover: i.handover,
        })),
        upcomingDeadlines: {
          handovers: upcomingHandovers,
          items: upcomingItems.map((i) => ({
            id: i.id, title: i.title, dueDate: i.dueDate, status: i.status, assignee: i.assignee, handover: i.handover,
          })),
        },
        recentActivity: recentActivity.map((a) => ({
          id: a.id, action: a.action, objectType: a.objectType, objectId: a.objectId,
          actor: a.actor, createdAt: a.createdAt, metadata: a.metadata,
        })),
      });
    }),
  );

  /** Final (or provisional) handover report built from stored records only. */
  router.get(
    '/handovers/:id/report',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const { handover, participantRoles } = await getHandoverForUser(t, user.id, param(req, 'id'));
      if (!canViewReport(t.roles, participantRoles)) throw notFound();
      const [org, participants, items, events, exceptions, commentCount, attachmentCount] = await Promise.all([
        prisma.organization.findFirst({ where: { id: t.orgId }, select: { name: true, type: true } }),
        prisma.handoverParticipant.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id },
          include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'asc' },
        }),
        prisma.handoverItem.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          include: {
            assignee: { select: { name: true } }, validatedBy: { select: { name: true } },
            _count: { select: { attachments: true } },
          },
        }),
        prisma.handoverItemEvent.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id }, orderBy: { createdAt: 'asc' },
          include: { actor: { select: { name: true } }, item: { select: { title: true } } },
        }),
        prisma.handoverException.findMany({
          where: { organizationId: t.orgId, handoverId: handover.id },
          include: { recordedBy: { select: { name: true } } },
        }),
        prisma.comment.count({ where: { organizationId: t.orgId, item: { handoverId: handover.id } } }),
        prisma.attachment.count({ where: { organizationId: t.orgId, handoverItem: { handoverId: handover.id } } }),
      ]);
      const progress = computeProgress(items);
      const clarificationsByItem = new Map<string, number>();
      for (const e of events) {
        if (e.toStatus === 'NEEDS_CLARIFICATION') {
          clarificationsByItem.set(e.itemId, (clarificationsByItem.get(e.itemId) ?? 0) + 1);
        }
      }
      const end = handover.completedAt ?? handover.cancelledAt ?? null;
      const started = handover.startedAt ?? handover.startDate ?? null;
      await logActivity(prisma, {
        organizationId: t.orgId, actorId: user.id, action: 'report.generated', objectType: 'handover',
        objectId: handover.id, metadata: { handoverId: handover.id, final: handover.status === 'COMPLETED' },
      });
      res.json({
        generatedAt: new Date(),
        generatedBy: user.name,
        isFinal: handover.status === 'COMPLETED',
        organization: org,
        handover: {
          id: handover.id, title: handover.title, description: handover.description, reason: handover.reason,
          status: handover.status, priority: handover.priority, startDate: handover.startDate,
          startedAt: handover.startedAt, deadline: handover.deadline, completedAt: handover.completedAt,
          cancelledAt: handover.cancelledAt, cancelReason: handover.cancelReason,
          durationDays: started && end ? Math.max(0, Math.round((end.getTime() - started.getTime()) / DAY)) : null,
        },
        participants: participants.map((p) => ({ userId: p.userId, name: p.user.name, email: p.user.email, role: p.role })),
        totals: {
          items: progress.total, mandatoryItems: progress.mandatoryTotal, validatedItems: progress.validated,
          mandatoryValidated: progress.mandatoryValidated, incompleteItems: progress.total - progress.validated,
          clarificationRequests: [...clarificationsByItem.values()].reduce((a, b) => a + b, 0),
          comments: commentCount, attachments: attachmentCount, percent: progress.percent,
        },
        progress,
        items: items.map((i) => ({
          id: i.id, title: i.title, category: i.category, isMandatory: i.isMandatory, status: i.status,
          assignee: i.assignee?.name ?? null, submittedAt: i.submittedAt, validatedAt: i.validatedAt,
          validatedBy: i.validatedBy?.name ?? null, clarifications: clarificationsByItem.get(i.id) ?? 0,
          attachments: i._count.attachments, blockedReason: i.blockedReason,
        })),
        incompleteItems: items
          .filter((i) => i.status !== 'VALIDATED')
          .map((i) => ({ id: i.id, title: i.title, status: i.status, isMandatory: i.isMandatory })),
        clarifications: events
          .filter((e) => e.toStatus === 'NEEDS_CLARIFICATION')
          .map((e) => ({ itemTitle: e.item.title, requestedBy: e.actor.name, at: e.createdAt, comment: e.comment })),
        exceptions: exceptions.map((e) => ({
          reason: e.reason, recordedBy: e.recordedBy.name, at: e.createdAt, snapshot: e.snapshot,
        })),
        timeline: events.map((e) => ({
          at: e.createdAt, itemTitle: e.item.title, actor: e.actor.name, from: e.fromStatus, to: e.toStatus,
        })),
      });
    }),
  );

  return router;
}

/** Personal dashboard across the user's organizations (membership-filtered). */
export function meTasksRoutes(): Router {
  const router = Router();

  router.get(
    '/tasks',
    h(async (_req, res) => {
      const { user } = getAuth(res);
      const memberships = await prisma.membership.findMany({
        where: { userId: user.id, status: 'ACTIVE' },
        include: { organization: { select: { id: true, name: true } } },
      });
      const orgIds = memberships.map((m) => m.organizationId);
      const orgName = new Map(memberships.map((m) => [m.organizationId, m.organization.name]));
      const now = new Date();
      const activeHandover = { status: { in: [...ACTIVE] } } as const;

      const [toTransmit, toReview, deadlines] = await Promise.all([
        prisma.handoverItem.findMany({
          where: {
            organizationId: { in: orgIds }, assigneeId: user.id, status: { in: [...OPEN_ITEM] },
            handover: { ...activeHandover, participants: { some: { userId: user.id } } },
          },
          orderBy: [{ dueDate: 'asc' }], take: 50,
          include: { handover: { select: { id: true, title: true } } },
        }),
        prisma.handoverItem.findMany({
          where: {
            organizationId: { in: orgIds }, status: 'SUBMITTED',
            OR: [{ submittedById: { not: user.id } }, { submittedById: null }],
            handover: {
              ...activeHandover,
              participants: { some: { userId: user.id, role: { in: ['SUCCESSOR', 'SUPERVISOR'] } } },
            },
          },
          orderBy: [{ submittedAt: 'asc' }], take: 50,
          include: { handover: { select: { id: true, title: true } } },
        }),
        prisma.handover.findMany({
          where: {
            organizationId: { in: orgIds }, ...activeHandover, participants: { some: { userId: user.id } },
            deadline: { lte: new Date(now.getTime() + 14 * DAY) },
          },
          orderBy: { deadline: 'asc' }, take: 20, select: { id: true, title: true, deadline: true, organizationId: true },
        }),
      ]);

      const dto = (
        i: { id: string; title: string; status: string; dueDate: Date | null; organizationId: string; handover: { id: string; title: string } },
        kind: 'TRANSMIT' | 'REVIEW',
      ) => ({
        id: i.id, title: i.title, status: i.status, dueDate: i.dueDate, kind,
        overdue: i.dueDate !== null && i.dueDate < now,
        organization: { id: i.organizationId, name: orgName.get(i.organizationId) ?? '' },
        handover: i.handover,
        link: `/app/o/${i.organizationId}/transmissions/${i.handover.id}`,
      });
      const toTransmitDto = toTransmit.map((i) => dto(i, 'TRANSMIT'));
      const toReviewDto = toReview.map((i) => dto(i, 'REVIEW'));
      const nextActions = [...toTransmitDto, ...toReviewDto]
        .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity))
        .slice(0, 5);
      res.json({
        toTransmit: toTransmitDto,
        toReview: toReviewDto,
        nextActions,
        upcomingDeadlines: deadlines.map((d) => ({
          id: d.id, title: d.title, deadline: d.deadline,
          organization: { id: d.organizationId, name: orgName.get(d.organizationId) ?? '' },
          link: `/app/o/${d.organizationId}/transmissions/${d.id}`,
        })),
      });
    }),
  );

  return router;
}
