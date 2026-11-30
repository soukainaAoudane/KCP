import { changePlanSchema } from '@kcp/shared';
import { Router } from 'express';
import { logActivity } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getAuth, h, param, parse } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';

/** Platform-level operations only (no access to tenant business data). Guarded by requirePlatformAdmin. */
export function platformRoutes(): Router {
  const router = Router();

  router.get(
    '/orgs',
    h(async (_req, res) => {
      const rows = await prisma.organization.findMany({
        orderBy: { createdAt: 'desc' },
        include: { plan: true, _count: { select: { memberships: true, handovers: true } } },
      });
      res.json({
        items: rows.map((o) => ({
          id: o.id, name: o.name, type: o.type, createdAt: o.createdAt, plan: o.plan.code,
          members: o._count.memberships, handovers: o._count.handovers,
        })),
      });
    }),
  );

  router.patch(
    '/orgs/:id/plan',
    h(async (req, res) => {
      const id = param(req, 'id');
      const { planCode } = parse(changePlanSchema, req.body);
      const [org, plan] = await Promise.all([
        prisma.organization.findUnique({ where: { id } }),
        prisma.subscriptionPlan.findUnique({ where: { code: planCode } }),
      ]);
      if (!org) throw notFound();
      if (!plan) throw badRequest('Plan inconnu.', 'INVALID_PLAN');
      await prisma.$transaction(async (tx) => {
        await tx.organization.update({ where: { id }, data: { planId: plan.id } });
        await logActivity(tx, {
          organizationId: id, actorId: getAuth(res).user.id, action: 'plan.changed',
          objectType: 'organization', objectId: id, metadata: { planCode },
        });
      });
      res.json({ id, plan: planCode });
    }),
  );

  return router;
}
