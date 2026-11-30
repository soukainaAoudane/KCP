import { listNotificationsQuerySchema, orgSettingsSchema } from '@kcp/shared';
import { Router } from 'express';
import { getAuth, h, pageArgs, paged, param, parse } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { prisma } from '../lib/prisma.js';

const DAY = 86_400_000;
const day = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Deadline notifications are generated lazily (no background worker in the MVP) and de-duplicated
 * with a unique (userId, dedupeKey): one reminder per item and due date, one "overdue" per item.
 */
export async function ensureDeadlineNotifications(userId: string, orgIds: string[]): Promise<void> {
  if (orgIds.length === 0) return;
  const now = new Date();
  const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, settings: true } });
  const reminderDays = new Map(
    orgs.map((o) => [o.id, orgSettingsSchema.parse(o.settings ?? {}).reminderDays]),
  );
  const maxDays = Math.max(3, ...reminderDays.values());
  const items = await prisma.handoverItem.findMany({
    where: {
      organizationId: { in: orgIds }, assigneeId: userId, status: { not: 'VALIDATED' },
      dueDate: { lte: new Date(now.getTime() + maxDays * DAY) },
      handover: { status: { in: ['IN_PROGRESS', 'PENDING_REVIEW'] } },
    },
    select: { id: true, title: true, dueDate: true, organizationId: true, handoverId: true },
  });
  await prisma.$transaction(async (tx) => {
    for (const item of items) {
      if (!item.dueDate) continue;
      const overdue = item.dueDate < now;
      const within = item.dueDate.getTime() - now.getTime() <= (reminderDays.get(item.organizationId) ?? 3) * DAY;
      if (!overdue && !within) continue;
      await notify(tx, [{
        userId, organizationId: item.organizationId, type: 'DEADLINE_APPROACHING',
        title: overdue ? 'Échéance dépassée' : 'Échéance proche',
        body: `« ${item.title} » — échéance le ${day(item.dueDate)}.`,
        link: `/app/o/${item.organizationId}/transmissions/${item.handoverId}`,
        dedupeKey: `deadline:${item.id}:${overdue ? 'late' : day(item.dueDate)}`,
      }]);
    }
  });
}

async function activeOrgIds(userId: string): Promise<string[]> {
  const rows = await prisma.membership.findMany({ where: { userId, status: 'ACTIVE' }, select: { organizationId: true } });
  return rows.map((r) => r.organizationId);
}

/** User-level notifications; only those of organizations where the user is still an active member. */
export function notificationRoutes(): Router {
  const router = Router();

  router.get(
    '/',
    h(async (req, res) => {
      const { user } = getAuth(res);
      const q = parse(listNotificationsQuerySchema, req.query);
      const orgIds = await activeOrgIds(user.id);
      await ensureDeadlineNotifications(user.id, orgIds);
      const where = { userId: user.id, organizationId: { in: orgIds }, ...(q.unread ? { readAt: null } : {}) };
      const [rows, total, unread] = await Promise.all([
        prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q.page, q.pageSize) }),
        prisma.notification.count({ where }),
        prisma.notification.count({ where: { userId: user.id, organizationId: { in: orgIds }, readAt: null } }),
      ]);
      res.json({
        ...paged(
          rows.map((n) => ({
            id: n.id, type: n.type, title: n.title, body: n.body, link: n.link,
            organizationId: n.organizationId, read: n.readAt !== null, createdAt: n.createdAt,
          })),
          total, q.page, q.pageSize,
        ),
        unread,
      });
    }),
  );

  router.get(
    '/unread-count',
    h(async (_req, res) => {
      const { user } = getAuth(res);
      const orgIds = await activeOrgIds(user.id);
      await ensureDeadlineNotifications(user.id, orgIds);
      const unread = await prisma.notification.count({
        where: { userId: user.id, organizationId: { in: orgIds }, readAt: null },
      });
      res.json({ unread });
    }),
  );

  router.post(
    '/read-all',
    h(async (_req, res) => {
      const { user } = getAuth(res);
      const result = await prisma.notification.updateMany({
        where: { userId: user.id, readAt: null }, data: { readAt: new Date() },
      });
      res.json({ updated: result.count });
    }),
  );

  router.post(
    '/:id/read',
    h(async (req, res) => {
      const { user } = getAuth(res);
      // userId in the filter: another user's notification id behaves like a non-existent one.
      const result = await prisma.notification.updateMany({
        where: { id: param(req, 'id'), userId: user.id, readAt: null }, data: { readAt: new Date() },
      });
      res.json({ updated: result.count });
    }),
  );

  return router;
}
