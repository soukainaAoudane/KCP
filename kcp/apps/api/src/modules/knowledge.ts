import {
  createCategorySchema,
  createKnowledgeSchema,
  detectSecrets,
  isManager,
  listKnowledgeQuerySchema,
  updateCategorySchema,
  updateKnowledgeSchema,
} from '@kcp/shared';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { logActivity } from '../lib/audit.js';
import type { TenantInfo } from '../lib/context.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, pageArgs, paged, param, parse } from '../lib/http.js';
import { prisma, type Json } from '../lib/prisma.js';
import { requirePermission } from '../middleware/permission.js';
import { readableEntryWhere } from './access.js';

async function assertCategory(orgId: string, categoryId: string): Promise<void> {
  const category = await prisma.knowledgeCategory.findFirst({
    where: { id: categoryId, organizationId: orgId, archivedAt: null },
  });
  if (!category) throw badRequest('Catégorie inconnue pour cette organisation.', 'INVALID_CATEGORY');
}

async function assertActiveMember(orgId: string, userId: string): Promise<void> {
  const membership = await prisma.membership.findFirst({
    where: { organizationId: orgId, userId, status: 'ACTIVE' },
  });
  if (!membership) throw badRequest('Le propriétaire doit être un membre actif.', 'INVALID_OWNER');
}

const canEditEntry = (t: TenantInfo, userId: string, e: { ownerId: string; createdById: string }): boolean =>
  isManager(t.roles) || e.ownerId === userId || e.createdById === userId;

function entryDto(
  e: {
    id: string; title: string; description: string; priority: string; visibility: string; tags: string[];
    version: number; archivedAt: Date | null; createdAt: Date; updatedAt: Date; categoryId: string;
    category: { id: string; name: string }; owner: { id: string; name: string };
    ownerId: string; createdById: string;
    _count?: { attachments: number };
    attachments?: { id: string; originalName: string; mimeType: string; sizeBytes: number; createdAt: Date }[];
  },
  t: TenantInfo,
  userId: string,
) {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    priority: e.priority,
    visibility: e.visibility,
    tags: e.tags,
    version: e.version,
    archived: e.archivedAt !== null,
    category: e.category,
    owner: e.owner,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    attachmentCount: e._count?.attachments ?? e.attachments?.length ?? 0,
    ...(e.attachments ? { attachments: e.attachments } : {}),
    canEdit: canEditEntry(t, userId, e),
  };
}

const entryInclude = {
  category: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true } },
} as const;

export function knowledgeRoutes(): Router {
  const router = Router();

  /* ---------------- categories ---------------- */
  router.get(
    '/categories',
    requirePermission('knowledge.read'),
    h(async (_req, res) => {
      const t = getTenant(res);
      const rows = await prisma.knowledgeCategory.findMany({
        where: { organizationId: t.orgId },
        orderBy: [{ position: 'asc' }, { name: 'asc' }],
      });
      res.json({
        items: rows.map((c) => ({ id: c.id, name: c.name, isSystem: c.isSystem, archived: c.archivedAt !== null })),
      });
    }),
  );

  router.post(
    '/categories',
    requirePermission('category.manage'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { name } = parse(createCategorySchema, req.body);
      const exists = await prisma.knowledgeCategory.findFirst({ where: { organizationId: t.orgId, name } });
      if (exists) throw conflict('Une catégorie porte déjà ce nom.', 'CATEGORY_EXISTS');
      const count = await prisma.knowledgeCategory.count({ where: { organizationId: t.orgId } });
      const category = await prisma.$transaction(async (tx) => {
        const created = await tx.knowledgeCategory.create({
          data: { organizationId: t.orgId, name, position: count },
        });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: getAuth(res).user.id,
          action: 'category.created', objectType: 'category', objectId: created.id, metadata: { name },
        });
        return created;
      });
      res.status(201).json({ id: category.id, name: category.name, isSystem: false, archived: false });
    }),
  );

  router.patch(
    '/categories/:id',
    requirePermission('category.manage'),
    h(async (req, res) => {
      const t = getTenant(res);
      const id = param(req, 'id');
      const input = parse(updateCategorySchema, req.body);
      const current = await prisma.knowledgeCategory.findFirst({ where: { id, organizationId: t.orgId } });
      if (!current) throw notFound();
      if (input.name && input.name !== current.name) {
        const dup = await prisma.knowledgeCategory.findFirst({ where: { organizationId: t.orgId, name: input.name } });
        if (dup) throw conflict('Une catégorie porte déjà ce nom.', 'CATEGORY_EXISTS');
      }
      const updated = await prisma.knowledgeCategory.update({
        where: { id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.archived === undefined ? {} : { archivedAt: input.archived ? new Date() : null }),
        },
      });
      await logActivity(prisma, {
        organizationId: t.orgId, actorId: getAuth(res).user.id,
        action: 'category.updated', objectType: 'category', objectId: id,
      });
      res.json({ id: updated.id, name: updated.name, archived: updated.archivedAt !== null });
    }),
  );

  /* ---------------- entries ---------------- */
  router.get(
    '/knowledge',
    requirePermission('knowledge.read'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const q = parse(listKnowledgeQuerySchema, req.query);
      const filters: Prisma.KnowledgeEntryWhereInput[] = [readableEntryWhere(t, user.id)];
      filters.push(q.archived ? { archivedAt: { not: null } } : { archivedAt: null });
      if (q.categoryId) filters.push({ categoryId: q.categoryId });
      if (q.priority) filters.push({ priority: q.priority });
      if (q.ownerId) filters.push({ ownerId: q.ownerId });
      if (q.tag) filters.push({ tags: { has: q.tag } });
      if (q.q) {
        filters.push({
          OR: [
            { title: { contains: q.q, mode: 'insensitive' } },
            { description: { contains: q.q, mode: 'insensitive' } },
            { tags: { has: q.q.toLowerCase() } },
          ],
        });
      }
      const where: Prisma.KnowledgeEntryWhereInput = { AND: filters };
      const orderBy: Prisma.KnowledgeEntryOrderByWithRelationInput =
        q.sort === 'title' ? { title: q.order }
        : q.sort === 'createdAt' ? { createdAt: q.order }
        : q.sort === 'priority' ? { priority: q.order }
        : { updatedAt: q.order };
      const [rows, total] = await Promise.all([
        prisma.knowledgeEntry.findMany({
          where, orderBy, ...pageArgs(q.page, q.pageSize),
          include: { ...entryInclude, _count: { select: { attachments: true } } },
        }),
        prisma.knowledgeEntry.count({ where }),
      ]);
      res.json(paged(rows.map((e) => entryDto(e, t, user.id)), total, q.page, q.pageSize));
    }),
  );

  router.post(
    '/knowledge',
    requirePermission('knowledge.write'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const input = parse(createKnowledgeSchema, req.body);
      await assertCategory(t.orgId, input.categoryId);
      const ownerId = input.ownerId ?? user.id;
      await assertActiveMember(t.orgId, ownerId);
      const created = await prisma.$transaction(async (tx) => {
        const entry = await tx.knowledgeEntry.create({
          data: {
            organizationId: t.orgId, categoryId: input.categoryId, title: input.title,
            description: input.description, priority: input.priority, ownerId,
            tags: input.tags, visibility: input.visibility, createdById: user.id,
          },
          include: entryInclude,
        });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'knowledge.created',
          objectType: 'knowledge', objectId: entry.id, metadata: { title: entry.title },
        });
        return entry;
      });
      res.status(201).json({
        ...entryDto(created, t, user.id),
        warnings: detectSecrets(input.title, input.description),
      });
    }),
  );

  router.get(
    '/knowledge/:id',
    requirePermission('knowledge.read'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const entry = await prisma.knowledgeEntry.findFirst({
        where: { AND: [{ id: param(req, 'id') }, readableEntryWhere(t, user.id)] },
        include: {
          ...entryInclude,
          attachments: {
            select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      if (!entry) throw notFound();
      res.json(entryDto(entry, t, user.id));
    }),
  );

  router.patch(
    '/knowledge/:id',
    requirePermission('knowledge.write'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const input = parse(updateKnowledgeSchema, req.body);
      const current = await prisma.knowledgeEntry.findFirst({
        where: { AND: [{ id: param(req, 'id') }, readableEntryWhere(t, user.id)] },
      });
      if (!current) throw notFound();
      if (!canEditEntry(t, user.id, current)) throw forbidden('Vous ne pouvez modifier que vos propres fiches.');
      if (current.archivedAt) throw conflict('Restaurez la fiche avant de la modifier.', 'ENTRY_ARCHIVED');
      if (input.categoryId) await assertCategory(t.orgId, input.categoryId);
      if (input.ownerId) await assertActiveMember(t.orgId, input.ownerId);

      const { changeSummary, ...fields } = input;
      const changed = Object.entries(fields).filter(([key, value]) => {
        if (value === undefined) return false;
        const before = current[key as keyof typeof current];
        return JSON.stringify(before) !== JSON.stringify(value);
      });
      if (changed.length === 0) {
        const same = await prisma.knowledgeEntry.findFirst({
          where: { id: current.id, organizationId: t.orgId },
          include: entryInclude,
        });
        if (!same) throw notFound();
        res.json({ ...entryDto(same, t, user.id), warnings: [] });
        return;
      }
      const updated = await prisma.$transaction(async (tx) => {
        // History: snapshot of the PREVIOUS version before overwriting.
        await tx.knowledgeEntryRevision.create({
          data: {
            organizationId: t.orgId, entryId: current.id, version: current.version,
            title: current.title, description: current.description,
            snapshot: {
              categoryId: current.categoryId, priority: current.priority, ownerId: current.ownerId,
              tags: current.tags, visibility: current.visibility,
            } as Json,
            changedById: user.id, changeSummary: changeSummary ?? null,
          },
        });
        const entry = await tx.knowledgeEntry.update({
          where: { id: current.id },
          data: { ...fields, version: { increment: 1 } },
          include: entryInclude,
        });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'knowledge.updated',
          objectType: 'knowledge', objectId: current.id,
          metadata: { fields: changed.map(([key]) => key), version: entry.version },
        });
        return entry;
      });
      res.json({
        ...entryDto(updated, t, user.id),
        warnings: detectSecrets(updated.title, updated.description),
      });
    }),
  );

  for (const action of ['archive', 'restore'] as const) {
    router.post(
      `/knowledge/:id/${action}`,
      requirePermission('knowledge.archive'),
      h(async (req, res) => {
        const t = getTenant(res);
        const { user } = getAuth(res);
        const id = param(req, 'id');
        const current = await prisma.knowledgeEntry.findFirst({ where: { id, organizationId: t.orgId } });
        if (!current) throw notFound();
        const archived = action === 'archive';
        if ((current.archivedAt !== null) === archived) {
          throw conflict(archived ? 'Fiche déjà archivée.' : 'Fiche non archivée.', 'STATE_CONFLICT');
        }
        await prisma.$transaction(async (tx) => {
          await tx.knowledgeEntry.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
          await logActivity(tx, {
            organizationId: t.orgId, actorId: user.id, action: `knowledge.${action}d`,
            objectType: 'knowledge', objectId: id,
          });
        });
        res.json({ id, archived });
      }),
    );
  }

  router.get(
    '/knowledge/:id/revisions',
    requirePermission('knowledge.read'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const entry = await prisma.knowledgeEntry.findFirst({
        where: { AND: [{ id: param(req, 'id') }, readableEntryWhere(t, user.id)] },
        select: { id: true },
      });
      if (!entry) throw notFound();
      const rows = await prisma.knowledgeEntryRevision.findMany({
        where: { entryId: entry.id, organizationId: t.orgId },
        orderBy: { version: 'desc' },
        include: { changedBy: { select: { id: true, name: true } } },
      });
      res.json({
        items: rows.map((r) => ({
          id: r.id, version: r.version, title: r.title, description: r.description,
          changeSummary: r.changeSummary, changedBy: r.changedBy, createdAt: r.createdAt,
        })),
      });
    }),
  );

  return router;
}
