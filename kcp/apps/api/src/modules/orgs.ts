import {
  PERMISSIONS,
  acceptInvitationSchema,
  categoriesForOrgType,
  createOrgSchema,
  hasPermission,
  inviteSchema,
  orgSettingsSchema,
  updateMemberSchema,
  updateOrgSchema,
  type OrgRole,
  type Permission,
} from '@kcp/shared';
import { Router } from 'express';
import type { AppContext, TenantInfo } from '../lib/context.js';
import { AppError, conflict, forbidden, notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, param, parse } from '../lib/http.js';
import { logActivity } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { prisma, type Json } from '../lib/prisma.js';
import { randomToken, sha256Hex } from '../lib/tokens.js';
import { requirePermission } from '../middleware/permission.js';
import { requireAuth } from '../middleware/session.js';

const INVITATION_TTL_MS = 7 * 24 * 3_600_000;
const ACTIVE_HANDOVER = ['DRAFT', 'IN_PROGRESS', 'PENDING_REVIEW'] as const;

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'org'}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
}

export async function createOrganization(
  userId: string,
  input: { name: string; type: 'ASSOCIATION' | 'COMPANY' },
) {
  const plan = await prisma.subscriptionPlan.findUnique({ where: { code: 'STARTER' } });
  if (!plan) {
    throw new AppError(503, 'REFERENCE_DATA_MISSING', 'Plans absents : exécutez « npm run db:reference ».');
  }
  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        name: input.name,
        type: input.type,
        slug: slugify(input.name),
        planId: plan.id,
        settings: orgSettingsSchema.parse({}) as Json,
      },
    });
    await tx.membership.create({ data: { userId, organizationId: org.id, roles: ['ORG_ADMIN'] } });
    await tx.knowledgeCategory.createMany({
      data: categoriesForOrgType(input.type).map((name, position) => ({
        organizationId: org.id,
        name,
        isSystem: true,
        position,
      })),
    });
    await logActivity(tx, {
      organizationId: org.id,
      actorId: userId,
      action: 'org.created',
      objectType: 'organization',
      objectId: org.id,
      metadata: { type: input.type },
    });
    return org;
  });
}

async function assertMemberCapacity(t: TenantInfo): Promise<void> {
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: t.planId } });
  if (!plan) return;
  const [members, pending] = await Promise.all([
    prisma.membership.count({ where: { organizationId: t.orgId, status: 'ACTIVE' } }),
    prisma.invitation.count({
      where: { organizationId: t.orgId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    }),
  ]);
  if (members + pending + 1 > plan.maxMembers) {
    throw conflict(
      `Limite de membres du plan « ${plan.name} » atteinte (${plan.maxMembers}).`,
      'PLAN_LIMIT_REACHED',
    );
  }
}

/** Refuses any change that would leave the organization without an active administrator. */
async function assertAdminRemains(orgId: string, targetMembershipId: string): Promise<void> {
  const others = await prisma.membership.count({
    where: {
      organizationId: orgId,
      status: 'ACTIVE',
      roles: { has: 'ORG_ADMIN' },
      id: { not: targetMembershipId },
    },
  });
  if (others === 0) {
    throw conflict('L’organisation doit conserver au moins un administrateur actif.', 'LAST_ADMIN');
  }
}

/** Public endpoints (no session needed): plan catalogue and invitation preview. */
export function orgPublicRoutes(): Router {
  const router = Router();

  router.get(
    '/plans',
    h(async (_req, res) => {
      const plans = await prisma.subscriptionPlan.findMany({ orderBy: { maxMembers: 'asc' } });
      res.json({
        notice: 'Plans de démonstration : la facturation n’est pas activée.',
        plans: plans.map((p) => ({
          code: p.code,
          name: p.name,
          maxMembers: p.maxMembers,
          maxStorageMb: p.maxStorageMb,
          features: p.features,
          isDemo: p.isDemo,
        })),
      });
    }),
  );

  router.get(
    '/invitations/preview',
    h(async (req, res) => {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const invitation = token
        ? await prisma.invitation.findUnique({
            where: { tokenHash: sha256Hex(token) },
            include: { organization: { select: { name: true } } },
          })
        : null;
      if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt < new Date()) {
        throw notFound('Invitation invalide ou expirée.');
      }
      res.json({
        organizationName: invitation.organization.name,
        email: invitation.email,
        roles: invitation.roles,
        expiresAt: invitation.expiresAt,
      });
    }),
  );

  return router;
}

/** Authenticated, not tenant-scoped: POST /orgs and POST /invitations/accept. */
export function orgAuthedRoutes(): Router {
  const router = Router();

  router.post(
    '/orgs',
    requireAuth,
    h(async (req, res) => {
      const input = parse(createOrgSchema, req.body);
      const org = await createOrganization(getAuth(res).user.id, input);
      res.status(201).json({ organization: { id: org.id, name: org.name, slug: org.slug, type: org.type } });
    }),
  );

  router.post(
    '/invitations/accept',
    requireAuth,
    h(async (req, res) => {
      const { token } = parse(acceptInvitationSchema, req.body);
      const { user } = getAuth(res);
      const invitation = await prisma.invitation.findUnique({ where: { tokenHash: sha256Hex(token) } });
      if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt < new Date()) {
        throw notFound('Invitation invalide ou expirée.');
      }
      if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
        throw forbidden(
          'Cette invitation a été envoyée à une autre adresse e-mail.',
          'INVITATION_EMAIL_MISMATCH',
        );
      }
      await prisma.$transaction(async (tx) => {
        const existing = await tx.membership.findUnique({
          where: { userId_organizationId: { userId: user.id, organizationId: invitation.organizationId } },
        });
        if (existing) {
          const roles = [...new Set([...existing.roles, ...invitation.roles])];
          await tx.membership.update({ where: { id: existing.id }, data: { roles, status: 'ACTIVE' } });
        } else {
          await tx.membership.create({
            data: { userId: user.id, organizationId: invitation.organizationId, roles: invitation.roles },
          });
        }
        await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
        await logActivity(tx, {
          organizationId: invitation.organizationId,
          actorId: user.id,
          action: 'invitation.accepted',
          objectType: 'invitation',
          objectId: invitation.id,
        });
        await notify(tx, [
          {
            userId: invitation.invitedById,
            organizationId: invitation.organizationId,
            type: 'INVITATION_ACCEPTED',
            title: 'Invitation acceptée',
            body: `${user.name} a rejoint l’organisation.`,
            link: `/app/o/${invitation.organizationId}/membres`,
          },
        ]);
      });
      res.json({ organizationId: invitation.organizationId });
    }),
  );

  return router;
}

/** Tenant-scoped routes mounted under /orgs/:orgId (membership already verified). */
export function orgScopedRoutes(app: AppContext): Router {
  const router = Router();

  router.get(
    '/',
    h(async (_req, res) => {
      const t = getTenant(res);
      const org = await prisma.organization.findFirst({
        where: { id: t.orgId },
        include: { plan: true },
      });
      if (!org) throw notFound();
      const permissions = Object.fromEntries(
        (Object.keys(PERMISSIONS) as Permission[]).map((p) => [p, hasPermission(t.roles, p)]),
      );
      res.json({
        id: org.id,
        name: org.name,
        slug: org.slug,
        type: org.type,
        settings: orgSettingsSchema.parse(org.settings ?? {}),
        plan: { code: org.plan.code, name: org.plan.name, isDemo: org.plan.isDemo },
        myRoles: t.roles,
        permissions,
      });
    }),
  );

  router.patch(
    '/',
    requirePermission('org.update'),
    h(async (req, res) => {
      const t = getTenant(res);
      const input = parse(updateOrgSchema, req.body);
      const current = await prisma.organization.findFirst({ where: { id: t.orgId } });
      if (!current) throw notFound();
      const settings = orgSettingsSchema.parse({
        ...(typeof current.settings === 'object' && current.settings ? current.settings : {}),
        ...(input.settings ?? {}),
      });
      const org = await prisma.$transaction(async (tx) => {
        const updated = await tx.organization.update({
          where: { id: t.orgId },
          data: { ...(input.name ? { name: input.name } : {}), settings: settings as Json },
        });
        await logActivity(tx, {
          organizationId: t.orgId,
          actorId: getAuth(res).user.id,
          action: 'org.updated',
          objectType: 'organization',
          objectId: t.orgId,
        });
        return updated;
      });
      res.json({ id: org.id, name: org.name, settings });
    }),
  );

  router.get(
    '/plan',
    requirePermission('plan.read'),
    h(async (_req, res) => {
      const t = getTenant(res);
      const plan = await prisma.subscriptionPlan.findUnique({ where: { id: t.planId } });
      const [members, pending, storage] = await Promise.all([
        prisma.membership.count({ where: { organizationId: t.orgId, status: 'ACTIVE' } }),
        prisma.invitation.count({
          where: { organizationId: t.orgId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }),
        prisma.attachment.aggregate({ where: { organizationId: t.orgId }, _sum: { sizeBytes: true } }),
      ]);
      res.json({
        notice: 'Plan de démonstration : la facturation n’est pas activée.',
        plan: plan && { code: plan.code, name: plan.name, isDemo: plan.isDemo, features: plan.features },
        limits: plan && { maxMembers: plan.maxMembers, maxStorageMb: plan.maxStorageMb },
        usage: { members, pendingInvitations: pending, storageBytes: storage._sum.sizeBytes ?? 0 },
      });
    }),
  );

  /* ---------------- members ---------------- */
  router.get(
    '/members',
    requirePermission('member.list'),
    h(async (_req, res) => {
      const t = getTenant(res);
      const rows = await prisma.membership.findMany({
        where: { organizationId: t.orgId },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' },
      });
      res.json({
        items: rows.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          email: m.user.email,
          roles: m.roles,
          status: m.status,
          joinedAt: m.createdAt,
        })),
      });
    }),
  );

  router.patch(
    '/members/:id',
    requirePermission('member.manage'),
    h(async (req, res) => {
      const t = getTenant(res);
      const id = param(req, 'id');
      const input = parse(updateMemberSchema, req.body);
      const target = await prisma.membership.findFirst({ where: { id, organizationId: t.orgId } });
      if (!target) throw notFound();
      const nextRoles = (input.roles ?? target.roles) as OrgRole[];
      const nextStatus = input.status ?? target.status;
      const staysAdmin = nextRoles.includes('ORG_ADMIN') && nextStatus === 'ACTIVE';
      if (target.roles.includes('ORG_ADMIN') && target.status === 'ACTIVE' && !staysAdmin) {
        await assertAdminRemains(t.orgId, target.id);
      }
      const updated = await prisma.$transaction(async (tx) => {
        const m = await tx.membership.update({ where: { id }, data: { roles: nextRoles, status: nextStatus } });
        await logActivity(tx, {
          organizationId: t.orgId,
          actorId: getAuth(res).user.id,
          action: 'member.updated',
          objectType: 'membership',
          objectId: id,
          metadata: { userId: target.userId, from: { roles: target.roles, status: target.status }, to: { roles: nextRoles, status: nextStatus } },
        });
        return m;
      });
      res.json({ id: updated.id, roles: updated.roles, status: updated.status });
    }),
  );

  router.delete(
    '/members/:id',
    requirePermission('member.manage'),
    h(async (req, res) => {
      const t = getTenant(res);
      const id = param(req, 'id');
      const target = await prisma.membership.findFirst({ where: { id, organizationId: t.orgId } });
      if (!target) throw notFound();
      if (target.roles.includes('ORG_ADMIN') && target.status === 'ACTIVE') {
        await assertAdminRemains(t.orgId, target.id);
      }
      const inHandover = await prisma.handoverParticipant.count({
        where: {
          organizationId: t.orgId,
          userId: target.userId,
          handover: { status: { in: [...ACTIVE_HANDOVER] } },
        },
      });
      if (inHandover > 0) {
        throw conflict(
          'Ce membre participe à une transmission en cours : retirez-le de la transmission d’abord.',
          'MEMBER_IN_ACTIVE_HANDOVER',
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.membership.delete({ where: { id } });
        await logActivity(tx, {
          organizationId: t.orgId,
          actorId: getAuth(res).user.id,
          action: 'member.removed',
          objectType: 'membership',
          objectId: id,
          metadata: { userId: target.userId },
        });
      });
      res.json({ ok: true });
    }),
  );

  /* ---------------- invitations ---------------- */
  router.get(
    '/invitations',
    requirePermission('member.invite'),
    h(async (_req, res) => {
      const t = getTenant(res);
      const rows = await prisma.invitation.findMany({
        where: { organizationId: t.orgId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      res.json({
        items: rows.map((i) => ({ id: i.id, email: i.email, roles: i.roles, expiresAt: i.expiresAt, createdAt: i.createdAt })),
      });
    }),
  );

  router.post(
    '/invitations',
    requirePermission('member.invite'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const input = parse(inviteSchema, req.body);
      // Only org admins may hand out the admin role.
      if (input.roles.includes('ORG_ADMIN') && !t.roles.includes('ORG_ADMIN')) {
        throw forbidden('Seul un administrateur peut inviter un autre administrateur.');
      }
      const existingUser = await prisma.user.findUnique({ where: { email: input.email } });
      if (existingUser) {
        const membership = await prisma.membership.findUnique({
          where: { userId_organizationId: { userId: existingUser.id, organizationId: t.orgId } },
        });
        if (membership && membership.status === 'ACTIVE') {
          throw conflict('Cette personne est déjà membre de l’organisation.', 'ALREADY_MEMBER');
        }
      }
      await prisma.invitation.updateMany({
        where: { organizationId: t.orgId, email: input.email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await assertMemberCapacity(t);
      const token = randomToken(32);
      const org = await prisma.organization.findFirst({ where: { id: t.orgId }, select: { name: true } });
      const invitation = await prisma.$transaction(async (tx) => {
        const created = await tx.invitation.create({
          data: {
            organizationId: t.orgId,
            email: input.email,
            roles: input.roles,
            tokenHash: sha256Hex(token),
            invitedById: user.id,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          },
        });
        await logActivity(tx, {
          organizationId: t.orgId,
          actorId: user.id,
          action: 'invitation.created',
          objectType: 'invitation',
          objectId: created.id,
          metadata: { email: input.email, roles: input.roles },
        });
        return created;
      });
      const link = `${app.env.WEB_BASE_URL}/invitations/accepter?token=${token}`;
      await app.mailer.send({
        to: input.email,
        subject: `Invitation à rejoindre ${org?.name ?? 'une organisation'} sur KCP`,
        text: `${user.name} vous invite à rejoindre « ${org?.name ?? ''} » sur KCP (lien valable 7 jours) :\n${link}`,
      });
      res.status(201).json({
        id: invitation.id,
        email: invitation.email,
        roles: invitation.roles,
        expiresAt: invitation.expiresAt,
        // Local development alternative when no e-mail provider is configured.
        ...(app.mailer.kind === 'console' ? { devInviteLink: link } : {}),
      });
    }),
  );

  router.delete(
    '/invitations/:id',
    requirePermission('member.invite'),
    h(async (req, res) => {
      const t = getTenant(res);
      const id = param(req, 'id');
      const result = await prisma.invitation.updateMany({
        where: { id, organizationId: t.orgId, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count === 0) throw notFound();
      await logActivity(prisma, {
        organizationId: t.orgId,
        actorId: getAuth(res).user.id,
        action: 'invitation.revoked',
        objectType: 'invitation',
        objectId: id,
      });
      res.json({ ok: true });
    }),
  );

  return router;
}
