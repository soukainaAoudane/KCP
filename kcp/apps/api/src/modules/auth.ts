import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from '@kcp/shared';
import { Router } from 'express';
import type { AppContext } from '../lib/context.js';
import { AppError, conflict } from '../lib/errors.js';
import { getAuth, h, parse } from '../lib/http.js';
import { dummyVerify, hashPassword, verifyPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { randomToken, sha256Hex } from '../lib/tokens.js';
import type { Limiters } from '../middleware/rateLimit.js';
import {
  CSRF_COOKIE,
  clearAuthCookies,
  requireAuth,
  revokeAllSessions,
  revokeSessionFromRequest,
  setCsrfCookie,
  startSession,
} from '../middleware/session.js';
import { isValidCsrfToken } from '../lib/csrf.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const RESET_TTL_MS = 60 * 60_000;

const publicUser = (u: { id: string; email: string; name: string; locale: string; isPlatformAdmin: boolean }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  locale: u.locale,
  isPlatformAdmin: u.isPlatformAdmin,
});

async function organizationsOf(userId: string) {
  const memberships = await prisma.membership.findMany({
    where: { userId, status: 'ACTIVE' },
    include: { organization: { select: { id: true, name: true, slug: true, type: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return memberships.map((m) => ({ ...m.organization, roles: m.roles }));
}

export function authRoutes(app: AppContext, limiters: Limiters): Router {
  const router = Router();

  /** Issues (or reuses) the signed double-submit CSRF token. */
  router.get(
    '/csrf',
    h(async (req, res) => {
      const existing: unknown = req.cookies?.[CSRF_COOKIE];
      const reusable =
        typeof existing === 'string' && isValidCsrfToken(app.env.SESSION_SECRET, existing)
          ? existing
          : undefined;
      const token = setCsrfCookie(app, res, reusable);
      res.set('Cache-Control', 'no-store').json({ csrfToken: token });
    }),
  );

  router.post(
    '/register',
    limiters.auth,
    h(async (req, res) => {
      const input = parse(registerSchema, req.body);
      const existing = await prisma.user.findUnique({ where: { email: input.email } });
      if (existing) throw conflict('Un compte existe déjà avec cette adresse e-mail.', 'EMAIL_TAKEN');
      const user = await prisma.user.create({
        data: { email: input.email, name: input.name, passwordHash: await hashPassword(input.password) },
      });
      await revokeSessionFromRequest(req);
      await startSession(app, req, res, user.id);
      res.status(201).json({ user: publicUser(user) });
    }),
  );

  router.post(
    '/login',
    limiters.auth,
    h(async (req, res) => {
      const input = parse(loginSchema, req.body);
      const invalid = new AppError(
        401,
        'INVALID_CREDENTIALS',
        'Identifiants invalides, ou compte temporairement verrouillé.',
      );
      const user = await prisma.user.findUnique({ where: { email: input.email } });
      if (!user) {
        await dummyVerify(input.password);
        throw invalid;
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        await dummyVerify(input.password);
        throw invalid;
      }
      if (!(await verifyPassword(input.password, user.passwordHash))) {
        const updated = await prisma.user.update({
          where: { id: user.id },
          data: { failedLogins: { increment: 1 } },
        });
        if (updated.failedLogins >= MAX_FAILED_LOGINS) {
          await prisma.user.update({
            where: { id: user.id },
            data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
          });
        }
        throw invalid;
      }
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
      // Session rotation: the previous session (if any) is revoked before a new one is issued.
      await revokeSessionFromRequest(req);
      await startSession(app, req, res, user.id);
      res.json({ user: publicUser(user), organizations: await organizationsOf(user.id) });
    }),
  );

  router.post(
    '/logout',
    h(async (req, res) => {
      await revokeSessionFromRequest(req);
      clearAuthCookies(app, res);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/me',
    requireAuth,
    h(async (_req, res) => {
      const { user } = getAuth(res);
      res.json({ user, organizations: await organizationsOf(user.id) });
    }),
  );

  router.post(
    '/forgot-password',
    limiters.auth,
    h(async (req, res) => {
      const { email } = parse(forgotPasswordSchema, req.body);
      const user = await prisma.user.findUnique({ where: { email } });
      if (user) {
        const token = randomToken(32);
        await prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: sha256Hex(token),
            expiresAt: new Date(Date.now() + RESET_TTL_MS),
          },
        });
        const link = `${app.env.WEB_BASE_URL}/reinitialiser-mot-de-passe?token=${token}`;
        await app.mailer.send({
          to: user.email,
          subject: 'KCP — Réinitialisation de votre mot de passe',
          text: `Bonjour ${user.name},\n\nPour choisir un nouveau mot de passe (lien valable 1 heure) :\n${link}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
        });
      }
      // Always the same answer: no account enumeration.
      res.json({ ok: true });
    }),
  );

  router.post(
    '/reset-password',
    limiters.auth,
    h(async (req, res) => {
      const input = parse(resetPasswordSchema, req.body);
      const record = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: sha256Hex(input.token) },
      });
      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw new AppError(400, 'INVALID_RESET_TOKEN', 'Lien de réinitialisation invalide ou expiré.');
      }
      const passwordHash = await hashPassword(input.password);
      await prisma.$transaction([
        prisma.user.update({
          where: { id: record.userId },
          data: { passwordHash, failedLogins: 0, lockedUntil: null },
        }),
        prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
        prisma.session.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      res.json({ ok: true });
    }),
  );

  return router;
}

/** Profile endpoints mounted at /me (authenticated). */
export function profileRoutes(app: AppContext): Router {
  const router = Router();

  router.patch(
    '/',
    h(async (req, res) => {
      const input = parse(updateProfileSchema, req.body);
      const user = await prisma.user.update({
        where: { id: getAuth(res).user.id },
        data: { ...(input.name ? { name: input.name } : {}), ...(input.locale ? { locale: input.locale } : {}) },
      });
      res.json({ user: publicUser(user) });
    }),
  );

  router.post(
    '/password',
    h(async (req, res) => {
      const input = parse(changePasswordSchema, req.body);
      const { user: auth } = getAuth(res);
      const user = await prisma.user.findUnique({ where: { id: auth.id } });
      if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
        throw new AppError(400, 'WRONG_PASSWORD', 'Le mot de passe actuel est incorrect.');
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(input.newPassword) },
      });
      // Revocation on password change: every session dies, then a fresh one is issued for this device.
      await revokeAllSessions(user.id);
      await startSession(app, req, res, user.id);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/organizations',
    h(async (_req, res) => {
      res.json({ organizations: await organizationsOf(getAuth(res).user.id) });
    }),
  );

  return router;
}
