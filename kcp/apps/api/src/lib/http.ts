import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import type { AuthInfo, TenantInfo } from './context.js';
import { AppError, notFound, unauthorized } from './errors.js';

/** Express 4 does not catch rejected promises: forward them to the error handler. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): S['_output'] {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Données invalides.',
      result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  return result.data;
}

export function getAuth(res: Response): AuthInfo {
  const auth = res.locals.auth as AuthInfo | undefined;
  if (!auth) throw unauthorized();
  return auth;
}

export function getTenant(res: Response): TenantInfo {
  const tenant = res.locals.tenant as TenantInfo | undefined;
  if (!tenant) throw notFound();
  return tenant;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_RE.test(value);

/** Path parameter that must be a UUID; anything else is a 404 (no information leak). */
export function param(req: Request, name: string): string {
  const value = req.params[name];
  if (!isUuid(value)) throw notFound();
  return value;
}

export const pageArgs = (page: number, pageSize: number): { skip: number; take: number } => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

export const paged = <T>(items: T[], total: number, page: number, pageSize: number) => ({
  items,
  total,
  page,
  pageSize,
});
