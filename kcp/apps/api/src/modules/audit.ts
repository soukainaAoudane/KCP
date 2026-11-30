import { listAuditQuerySchema } from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { getTenant, h, pageArgs, paged, parse } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { requirePermission } from '../middleware/permission.js';

/** Read-only audit log (admins and managers). There is deliberately no write/update/delete route. */
export function auditRoutes(): Router {
  const router = Router();

  router.get(
    '/audit',
    requirePermission('audit.read'),
    h(async (req, res) => {
      const t = getTenant(res);
      const q = parse(listAuditQuerySchema, req.query);
      const where: Prisma.ActivityLogWhereInput = {
        organizationId: t.orgId,
        ...(q.action ? { action: { contains: q.action } } : {}),
        ...(q.objectType ? { objectType: q.objectType } : {}),
        ...(q.actorId ? { actorId: q.actorId } : {}),
        ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
      };
      const [rows, total] = await Promise.all([
        prisma.activityLog.findMany({
          where, orderBy: { createdAt: 'desc' }, ...pageArgs(q.page, q.pageSize),
          include: { actor: { select: { id: true, name: true } } },
        }),
        prisma.activityLog.count({ where }),
      ]);
      res.json(
        paged(
          rows.map((a) => ({
            id: a.id, action: a.action, objectType: a.objectType, objectId: a.objectId,
            actor: a.actor, metadata: a.metadata, createdAt: a.createdAt,
          })),
          total, q.page, q.pageSize,
        ),
      );
    }),
  );

  return router;
}
