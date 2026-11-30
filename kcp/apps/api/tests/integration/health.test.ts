import { healthResponseSchema } from '@kcp/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';

const env = parseEnv({
  DATABASE_URL: 'postgresql://kcp:pw@localhost:5432/kcp_test',
  SESSION_SECRET: `test-secret-${'x'.repeat(32)}`,
});
const app = createApp(env);

describe('GET /api/v1/health', () => {
  it('returns a payload matching the shared contract', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(() => healthResponseSchema.parse(res.body)).not.toThrow();
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('unknown API routes', () => {
  it('return a JSON 404 error envelope', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Ressource introuvable.' } });
  });

  it('return a JSON 400 error envelope for malformed JSON bodies', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{ not json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});
