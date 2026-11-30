import type { OrgRole, OrgType } from '@kcp/shared';
import type { RequestHandler } from 'express';
import type { TenantInfo } from '../lib/context.js';
import { getAuth, isUuid } from '../lib/http.js';
import { notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

/** Active membership of a user in an organization, or null. */
export async function loadTenant(userId: string, orgId: string): Promise<TenantInfo | null> {
  const membership = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId, organizationId: orgId } },
    include: { organization: { select: { id: true, type: true, planId: true } } },
  });
  if (!membership || membership.status !== 'ACTIVE') return null;
  return {
    orgId: membership.organizationId,
    orgType: membership.organization.type as OrgType,
    planId: membership.organization.planId,
    membershipId: membership.id,
    roles: membership.roles as OrgRole[],
  };
}

/**
 * The tenant comes ONLY from /orgs/:orgId in the URL and is accepted only if the authenticated user
 * holds an active membership. Anything else answers 404 so that organizations cannot be enumerated.
 * Platform administrators get no implicit access to tenant data.
 */
export const tenantMiddleware: RequestHandler = (req, res, next) => {
  const resolve = async (): Promise<void> => {
    const orgId = req.params.orgId;
    if (!isUuid(orgId)) throw notFound();
    const tenant = await loadTenant(getAuth(res).user.id, orgId);
    if (!tenant) throw notFound();
    res.locals.tenant = tenant;
  };
  resolve().then(() => next(), next);
};
