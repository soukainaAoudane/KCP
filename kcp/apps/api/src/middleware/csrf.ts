import type { RequestHandler } from 'express';
import type { Env } from '../config/env.js';
import { isValidCsrfToken } from '../lib/csrf.js';
import { forbidden } from '../lib/errors.js';
import { safeEqual } from '../lib/tokens.js';
import { CSRF_COOKIE } from './session.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function allowedOrigins(env: Env): string[] {
  return [...new Set([...env.CORS_ORIGINS, new URL(env.WEB_BASE_URL).origin])];
}

/**
 * CSRF protection for every state-changing request:
 *  1. if an Origin header is present it must be allow-listed;
 *  2. the X-CSRF-Token header must equal the signed double-submit cookie.
 */
export function csrfProtection(env: Env): RequestHandler {
  const origins = allowedOrigins(env);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin && !origins.includes(origin)) {
      return next(forbidden('Origine non autorisée.', 'ORIGIN_NOT_ALLOWED'));
    }
    const cookie: unknown = req.cookies?.[CSRF_COOKIE];
    const header = req.get('x-csrf-token');
    if (
      typeof cookie !== 'string' ||
      !header ||
      !safeEqual(cookie, header) ||
      !isValidCsrfToken(env.SESSION_SECRET, cookie)
    ) {
      return next(forbidden('Jeton CSRF invalide ou manquant.', 'CSRF_INVALID'));
    }
    next();
  };
}
