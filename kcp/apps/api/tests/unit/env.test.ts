import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseEnv } from '../../src/config/env.js';

const SECRET = `test-secret-${'x'.repeat(32)}`;
const base = {
  DATABASE_URL: 'postgresql://kcp:pw@localhost:5432/kcp_test',
  SESSION_SECRET: SECRET,
};

describe('parseEnv', () => {
  it('applies safe development defaults', () => {
    const env = parseEnv(base);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('defaults to secure cookies in production', () => {
    const env = parseEnv({ ...base, NODE_ENV: 'production' });
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('rejects insecure cookies in production', () => {
    expect(() => parseEnv({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' })).toThrow(
      EnvValidationError,
    );
  });

  it('rejects example secrets in production', () => {
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: 'production',
        SESSION_SECRET: 'change-me-use-a-long-random-value-0000',
      }),
    ).toThrow(EnvValidationError);
  });

  it('rejects short session secrets', () => {
    expect(() => parseEnv({ ...base, SESSION_SECRET: 'short' })).toThrow(EnvValidationError);
  });

  it('rejects non-PostgreSQL database URLs', () => {
    expect(() => parseEnv({ ...base, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      EnvValidationError,
    );
  });

  it('treats empty strings as unset', () => {
    const env = parseEnv({ ...base, COOKIE_SECURE: '', COOKIE_DOMAIN: '', PORT: '' });
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.COOKIE_DOMAIN).toBeUndefined();
    expect(env.PORT).toBe(4000);
  });

  it('requires SMTP settings when MAIL_DRIVER=smtp', () => {
    expect(() => parseEnv({ ...base, MAIL_DRIVER: 'smtp' })).toThrow(EnvValidationError);
  });

  it('never leaks secret values in error messages', () => {
    try {
      parseEnv({ ...base, SESSION_SECRET: 'tooshort-secret', PORT: '99999' });
      expect.unreachable('parseEnv should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      expect((err as Error).message).not.toContain('tooshort-secret');
    }
  });
});
