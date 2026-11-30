import { createHash, randomBytes } from 'node:crypto';
import {
  ITEM_EDITABLE_STATUSES,
  canManageHandover,
  hasPermission,
  isManager,
  isTransmitterSide,
  sanitizeFileName,
  sniffFile,
} from '@kcp/shared';
import { Router } from 'express';
import multer from 'multer';
import { logActivity } from '../lib/audit.js';
import type { AppContext } from '../lib/context.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { getAuth, getTenant, h, isUuid, param } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { actorFor, getItemForUser, readableEntryWhere } from './access.js';

const MB = 1024 * 1024;

/** multer decodes multipart file names as latin1; restore the UTF-8 original. */
const decodeName = (name: string): string => Buffer.from(name, 'latin1').toString('utf8');

const asciiFallback = (name: string): string => name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

export function attachmentRoutes(app: AppContext): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: app.env.UPLOAD_MAX_MB * MB, files: 1, fields: 5, parts: 8 },
  });

  router.post(
    '/attachments',
    upload.single('file'),
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const file = req.file;
      if (!file) throw badRequest('Aucun fichier reçu.', 'NO_FILE');
      const entryId: unknown = req.body?.entryId;
      const itemId: unknown = req.body?.itemId;
      if ((entryId === undefined) === (itemId === undefined)) {
        throw badRequest('Indiquez soit entryId, soit itemId.', 'INVALID_TARGET');
      }
      if ((entryId !== undefined && !isUuid(entryId)) || (itemId !== undefined && !isUuid(itemId))) {
        throw notFound();
      }

      const originalName = sanitizeFileName(decodeName(file.originalname));
      // Extension allow-list + magic bytes + size. The client-declared MIME type is ignored.
      const check = sniffFile(originalName, file.buffer, app.env.UPLOAD_MAX_MB * MB);
      if (!check.ok) throw new AppError(422, 'UPLOAD_REJECTED', check.reason);

      // Authorization on the target (tenant-scoped lookups: foreign IDs resolve to 404).
      if (typeof entryId === 'string') {
        if (!hasPermission(t.roles, 'knowledge.write')) throw forbidden();
        const entry = await prisma.knowledgeEntry.findFirst({
          where: { AND: [{ id: entryId }, readableEntryWhere(t, user.id)] },
        });
        if (!entry) throw notFound();
        if (!(isManager(t.roles) || entry.ownerId === user.id || entry.createdById === user.id)) throw forbidden();
        if (entry.archivedAt) throw conflict('Fiche archivée.', 'ENTRY_ARCHIVED');
      } else if (typeof itemId === 'string') {
        const { item, handover, participantRoles } = await getItemForUser(t, user.id, itemId);
        const actor = actorFor(t, user.id, participantRoles, item);
        if (!(isTransmitterSide(actor) || canManageHandover(t.roles, participantRoles))) throw forbidden();
        if (!['DRAFT', 'IN_PROGRESS'].includes(handover.status) || !ITEM_EDITABLE_STATUSES.includes(item.status)) {
          throw conflict('Les pièces jointes ne peuvent plus être modifiées pour cet élément.', 'ITEM_LOCKED');
        }
      }

      // Plan storage quota.
      const plan = await prisma.subscriptionPlan.findUnique({ where: { id: t.planId } });
      if (plan) {
        const used = await prisma.attachment.aggregate({ where: { organizationId: t.orgId }, _sum: { sizeBytes: true } });
        if ((used._sum.sizeBytes ?? 0) + file.size > plan.maxStorageMb * MB) {
          throw conflict('Quota de stockage du plan atteint.', 'PLAN_LIMIT_REACHED');
        }
      }

      const storageKey = `${t.orgId}/${randomBytes(16).toString('hex')}`;
      await app.storage.put(storageKey, file.buffer);
      try {
        const attachment = await prisma.$transaction(async (tx) => {
          const created = await tx.attachment.create({
            data: {
              organizationId: t.orgId,
              knowledgeEntryId: typeof entryId === 'string' ? entryId : null,
              handoverItemId: typeof itemId === 'string' ? itemId : null,
              originalName,
              mimeType: check.mime,
              sizeBytes: file.size,
              sha256: createHash('sha256').update(file.buffer).digest('hex'),
              storageKey,
              uploadedById: user.id,
            },
          });
          await logActivity(tx, {
            organizationId: t.orgId, actorId: user.id, action: 'attachment.uploaded',
            objectType: 'attachment', objectId: created.id,
            metadata: { name: originalName, size: file.size, entryId: entryId ?? null, itemId: itemId ?? null },
          });
          return created;
        });
        res.status(201).json({
          id: attachment.id, originalName: attachment.originalName, mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes, createdAt: attachment.createdAt,
        });
      } catch (err) {
        await app.storage.delete(storageKey).catch(() => undefined);
        throw err;
      }
    }),
  );

  router.get(
    '/attachments/:id/download',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const attachment = await prisma.attachment.findFirst({
        where: { id: param(req, 'id'), organizationId: t.orgId },
      });
      if (!attachment) throw notFound();
      if (attachment.knowledgeEntryId) {
        const entry = await prisma.knowledgeEntry.findFirst({
          where: { AND: [{ id: attachment.knowledgeEntryId }, readableEntryWhere(t, user.id)] },
          select: { id: true },
        });
        if (!entry) throw notFound();
      } else if (attachment.handoverItemId) {
        await getItemForUser(t, user.id, attachment.handoverItemId);
      } else {
        throw notFound();
      }
      let data: Buffer;
      try {
        data = await app.storage.get(attachment.storageKey);
      } catch {
        throw notFound('Fichier introuvable dans le stockage.');
      }
      res
        .status(200)
        .set({
          'Content-Type': attachment.mimeType,
          'Content-Length': String(data.length),
          // Always a download, never rendered inline; no sniffing; never cached by shared caches.
          'Content-Disposition': `attachment; filename="${asciiFallback(attachment.originalName)}"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        })
        .send(data);
    }),
  );

  router.delete(
    '/attachments/:id',
    h(async (req, res) => {
      const t = getTenant(res);
      const { user } = getAuth(res);
      const attachment = await prisma.attachment.findFirst({
        where: { id: param(req, 'id'), organizationId: t.orgId },
      });
      if (!attachment) throw notFound();
      if (!(isManager(t.roles) || attachment.uploadedById === user.id)) throw forbidden();
      if (attachment.handoverItemId) {
        const { item, handover } = await getItemForUser(t, user.id, attachment.handoverItemId);
        if (!['DRAFT', 'IN_PROGRESS'].includes(handover.status) || !ITEM_EDITABLE_STATUSES.includes(item.status)) {
          throw conflict('Les pièces jointes ne peuvent plus être modifiées pour cet élément.', 'ITEM_LOCKED');
        }
      } else if (attachment.knowledgeEntryId) {
        const entry = await prisma.knowledgeEntry.findFirst({
          where: { AND: [{ id: attachment.knowledgeEntryId }, readableEntryWhere(t, user.id)] },
          select: { id: true },
        });
        if (!entry) throw notFound();
      }
      await prisma.$transaction(async (tx) => {
        await tx.attachment.delete({ where: { id: attachment.id } });
        await logActivity(tx, {
          organizationId: t.orgId, actorId: user.id, action: 'attachment.deleted',
          objectType: 'attachment', objectId: attachment.id, metadata: { name: attachment.originalName },
        });
      });
      await app.storage.delete(attachment.storageKey).catch(() => undefined);
      res.json({ ok: true });
    }),
  );

  return router;
}
