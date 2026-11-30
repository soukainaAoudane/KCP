import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL doit commencer par postgresql://'),

    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET doit contenir au moins 32 caractères'),
    SESSION_TTL_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 90)
      .default(168),
    COOKIE_SECURE: booleanString.optional(),
    COOKIE_DOMAIN: z.string().optional(),
    TRUST_PROXY: booleanString.default('false'),
    RATE_LIMIT_ENABLED: booleanString.default('true'),

    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    WEB_BASE_URL: z.string().url().default('http://localhost:5173'),

    STORAGE_DRIVER: z.enum(['local']).default('local'),
    STORAGE_LOCAL_PATH: z.string().default('./storage'),
    UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(100).default(10),

    MAIL_DRIVER: z.enum(['console', 'smtp']).default('console'),
    MAIL_FROM: z.string().default('KCP <no-reply@kcp.local>'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_SECURE: booleanString.default('false'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.COOKIE_SECURE === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE=false est interdit en production',
        });
      }
      if (env.SESSION_SECRET.toLowerCase().includes('change-me')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET contient une valeur d’exemple : générez un secret aléatoire',
        });
      }
    }
    if (env.MAIL_DRIVER === 'smtp' && (!env.SMTP_HOST || !env.SMTP_PORT)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST et SMTP_PORT sont requis quand MAIL_DRIVER=smtp',
      });
    }
  })
  .transform((env) => ({
    ...env,
    // Secure cookies by default in production, relaxed for http://localhost development.
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  }));

export type Env = z.output<typeof envSchema>;

export class EnvValidationError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Configuration invalide :\n - ${problems.join('\n - ')}`);
    this.name = 'EnvValidationError';
    this.problems = problems;
  }
}

/**
 * Pure and testable: validates a raw environment object.
 * Empty strings are treated as "not set". Error messages never echo values (no secret leakage).
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'} : ${issue.message}`),
    );
  }
  return result.data;
}

/** Loads apps/api/.env (if present) then validates process.env. */
export function loadEnv(): Env {
  loadDotenv();
  return parseEnv(process.env);
}
