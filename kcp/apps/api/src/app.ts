import type { HealthResponse } from '@kcp/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router, type ErrorRequestHandler, type Express } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import type { Env } from './config/env.js';
import type { AppContext } from './lib/context.js';
import { AppError } from './lib/errors.js';
import { createMailer, type Mailer } from './mail/mailer.js';
import { allowedOrigins, csrfProtection } from './middleware/csrf.js';
import { createLimiters } from './middleware/rateLimit.js';
import { requireAuth, requirePlatformAdmin, sessionMiddleware } from './middleware/session.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { attachmentRoutes } from './modules/attachments.js';
import { auditRoutes } from './modules/audit.js';
import { authRoutes, profileRoutes } from './modules/auth.js';
import { dashboardRoutes, meTasksRoutes } from './modules/dashboard.js';
import { handoverRoutes } from './modules/handovers.js';
import { itemRoutes } from './modules/items.js';
import { knowledgeRoutes } from './modules/knowledge.js';
import { notificationRoutes } from './modules/notifications.js';
import { orgAuthedRoutes, orgPublicRoutes, orgScopedRoutes } from './modules/orgs.js';
import { platformRoutes } from './modules/platform.js';
import { LocalStorage, type StorageProvider } from './storage/storage.js';

export interface AppDeps {
  mailer?: Mailer;
  storage?: StorageProvider;
}

function httpStatusOf(err: unknown): number {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 600) return status;
  }
  return 500;
}

const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) },
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({
      error: { code: 'UPLOAD_REJECTED', message: tooBig ? 'Le fichier dépasse la taille maximale autorisée.' : 'Téléversement invalide.' },
    });
    return;
  }
  const prismaCode = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  if (typeof prismaCode === 'string' && /^P\d{4}$/.test(prismaCode)) {
    if (prismaCode === 'P2002') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'Cet élément existe déjà.' } });
      return;
    }
    if (prismaCode === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ressource introuvable.' } });
      return;
    }
  }
  const status = httpStatusOf(err);
  if (status >= 500) console.error('[kcp-api] erreur non gérée', err);
  res.status(status).json({
    error:
      status >= 500
        ? { code: 'INTERNAL_ERROR', message: 'Une erreur interne est survenue.' }
        : { code: 'BAD_REQUEST', message: 'Requête invalide.' },
  });
};

/**
 * Builds the Express application. Request pipeline for /api/v1:
 * helmet → CORS allow-list → JSON → cookies → rate limit → CSRF → session → routes
 * and, for /orgs/:orgId/*: requireAuth → tenant (active membership) → permission → handler.
 */
export function createApp(env: Env, deps: AppDeps = {}): Express {
  const ctx: AppContext = {
    env,
    mailer: deps.mailer ?? createMailer(env),
    storage: deps.storage ?? new LocalStorage(env.STORAGE_LOCAL_PATH),
  };
  const limiters = createLimiters(env);
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins(env), credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/v1/health', (_req, res) => {
    const body: HealthResponse = { status: 'ok', service: 'kcp-api', time: new Date().toISOString() };
    res.json(body);
  });

  const api = Router();
  api.use(limiters.api);
  api.use(csrfProtection(env));
  api.use(sessionMiddleware());

  api.use('/auth', authRoutes(ctx, limiters));
  api.use(orgPublicRoutes());
  api.use(orgAuthedRoutes());
  api.use('/me', requireAuth, profileRoutes(ctx));
  api.use('/me', requireAuth, meTasksRoutes());
  api.use('/notifications', requireAuth, notificationRoutes());
  api.use('/platform', requireAuth, requirePlatformAdmin, platformRoutes());

  const scoped = Router();
  scoped.use(orgScopedRoutes(ctx));
  scoped.use(knowledgeRoutes());
  scoped.use(handoverRoutes());
  scoped.use(itemRoutes());
  scoped.use(attachmentRoutes(ctx));
  scoped.use(dashboardRoutes());
  scoped.use(auditRoutes());
  api.use('/orgs/:orgId', requireAuth, tenantMiddleware, scoped);

  api.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ressource introuvable.' } });
  });
  app.use('/api/v1', api);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ressource introuvable.' } });
  });
  app.use(errorHandler);
  return app;
}
