import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const make = (env: Env, windowMs: number, limit: number): RequestHandler =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => !env.RATE_LIMIT_ENABLED,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'RATE_LIMITED', 'Trop de tentatives. Réessayez dans quelques minutes.')),
  });

export interface Limiters {
  /** login / register / reset: brute-force and abuse protection (per IP). */
  auth: RequestHandler;
  /** global safety net for the whole API (per IP). */
  api: RequestHandler;
}

export function createLimiters(env: Env): Limiters {
  return { auth: make(env, 15 * 60_000, 20), api: make(env, 60_000, 600) };
}
