import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppContext } from '../lib/context.js';
import { issueCsrfToken } from '../lib/csrf.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { getAuth } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { randomToken, sha256Hex } from '../lib/tokens.js';

export const SESSION_COOKIE = 'kcp_sid';
export const CSRF_COOKIE = 'kcp_csrf';

function baseCookie(app: AppContext): CookieOptions {
  return {
    secure: app.env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    ...(app.env.COOKIE_DOMAIN ? { domain: app.env.COOKIE_DOMAIN } : {}),
  };
}

/** Loads the session behind the HttpOnly cookie (hashed lookup) and exposes it on res.locals. */
export const sessionMiddleware =
  () =>
  (req: Request, res: Response, next: NextFunction): void => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length === 0) return next();
    prisma.session
      .findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: true } })
      .then((session) => {
        if (session && !session.revokedAt && session.expiresAt > new Date()) {
          const { user } = session;
          res.locals.auth = {
            sessionId: session.id,
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              locale: user.locale,
              isPlatformAdmin: user.isPlatformAdmin,
            },
          };
        }
        next();
      })
      .catch(next);
  };

export const requireAuth: RequestHandler = (_req, res, next) => {
  if (!res.locals.auth) return next(unauthorized());
  next();
};

export const requirePlatformAdmin: RequestHandler = (_req, res, next) => {
  try {
    if (!getAuth(res).user.isPlatformAdmin) throw forbidden();
    next();
  } catch (err) {
    next(err);
  }
};

export function setCsrfCookie(app: AppContext, res: Response, existing?: string): string {
  const token = existing ?? issueCsrfToken(app.env.SESSION_SECRET);
  res.cookie(CSRF_COOKIE, token, {
    ...baseCookie(app),
    httpOnly: false, // must be readable by the SPA to be echoed in X-CSRF-Token
    maxAge: app.env.SESSION_TTL_HOURS * 3_600_000,
  });
  return token;
}

/** Creates a brand-new session (rotation: the caller revokes the previous one first). */
export async function startSession(
  app: AppContext,
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const token = randomToken(32);
  const maxAge = app.env.SESSION_TTL_HOURS * 3_600_000;
  await prisma.session.create({
    data: {
      tokenHash: sha256Hex(token),
      userId,
      expiresAt: new Date(Date.now() + maxAge),
      ip: req.ip ?? null,
      userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
    },
  });
  res.cookie(SESSION_COOKIE, token, { ...baseCookie(app), httpOnly: true, maxAge });
  setCsrfCookie(app, res); // fresh CSRF token for the new session
}

export async function revokeSessionFromRequest(req: Request): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || !token) return;
  await prisma.session.updateMany({
    where: { tokenHash: sha256Hex(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export function clearAuthCookies(app: AppContext, res: Response): void {
  res.clearCookie(SESSION_COOKIE, { ...baseCookie(app), httpOnly: true });
  res.clearCookie(CSRF_COOKIE, baseCookie(app));
}
