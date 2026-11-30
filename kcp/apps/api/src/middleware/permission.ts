import { hasPermission, type Permission } from '@kcp/shared';
import type { RequestHandler } from 'express';
import { forbidden } from '../lib/errors.js';
import { getTenant } from '../lib/http.js';

/** Server-side RBAC gate for organization-level actions (see packages/shared/src/permissions.ts). */
export const requirePermission =
  (permission: Permission): RequestHandler =>
  (_req, res, next) => {
    try {
      if (!hasPermission(getTenant(res).roles, permission)) {
        throw forbidden('Vous n’avez pas la permission d’effectuer cette action.');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
