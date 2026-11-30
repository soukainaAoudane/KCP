import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { Client, HAS_DB, PASSWORD, buildTestApp, registerUser, resetDb, uniqueEmail } from '../helpers.js';

const { app, mailer } = buildTestApp();
const cookieOf = (res: { headers: Record<string, unknown> }, name: string): string => {
  const list = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  return list.find((c) => c.startsWith(`${name}=`)) ?? '';
};

describe.skipIf(!HAS_DB)('authentication & sessions', () => {
  beforeAll(resetDb);

  it('registers, sets an HttpOnly SameSite=Lax session cookie and exposes /auth/me', async () => {
    const client = new Client(app);
    await client.refreshCsrf();
    const res = await client.post('/auth/register', { name: 'Amina Test', email: uniqueEmail(), password: PASSWORD });
    expect(res.status).toBe(201);
    const sid = cookieOf(res, 'kcp_sid');
    expect(sid).toMatch(/HttpOnly/);
    expect(sid).toMatch(/SameSite=Lax/);
    expect(sid).not.toMatch(/Secure/); // development/test over http
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    await client.refreshCsrf();
    const me = await client.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Amina Test');
  });

  it('marks cookies Secure in production configuration', async () => {
    const prod = buildTestApp({ NODE_ENV: 'production', SESSION_SECRET: `prod-${'y'.repeat(40)}` });
    const client = new Client(prod.app);
    await client.refreshCsrf();
    const res = await client.post('/auth/register', { name: 'Prod User', email: uniqueEmail(), password: PASSWORD });
    expect(cookieOf(res, 'kcp_sid')).toMatch(/Secure/);
  });

  it('rejects weak passwords and duplicate e-mails', async () => {
    const client = new Client(app);
    await client.refreshCsrf();
    const weak = await client.post('/auth/register', { name: 'Weak', email: uniqueEmail(), password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
    const email = uniqueEmail();
    expect((await client.post('/auth/register', { name: 'One', email, password: PASSWORD })).status).toBe(201);
    const other = new Client(app);
    await other.refreshCsrf();
    expect((await other.post('/auth/register', { name: 'Two', email, password: PASSWORD })).status).toBe(409);
  });

  it('requires a valid CSRF token on every state-changing request', async () => {
    const client = new Client(app);
    await client.refreshCsrf();
    const missing = await client.agent.post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('CSRF_INVALID');
    const forged = await client.agent
      .post('/api/v1/auth/login')
      .set('Cookie', 'kcp_csrf=forged.value')
      .set('X-CSRF-Token', 'forged.value')
      .send({ email: 'a@b.co', password: 'x' });
    expect(forged.status).toBe(403);
    const badOrigin = await client.agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', client.csrf)
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.co', password: 'x' });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('answers identically for unknown e-mails and wrong passwords', async () => {
    const user = await registerUser(app);
    const anon = new Client(app);
    await anon.refreshCsrf();
    const unknown = await anon.post('/auth/login', { email: uniqueEmail(), password: PASSWORD });
    const wrong = await anon.post('/auth/login', { email: user.email, password: 'Wrong-Password-1' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('locks the account temporarily after repeated failures', async () => {
    const user = await registerUser(app);
    const anon = new Client(app);
    await anon.refreshCsrf();
    for (let i = 0; i < 5; i += 1) await anon.post('/auth/login', { email: user.email, password: 'Wrong-Password-1' });
    const locked = await anon.post('/auth/login', { email: user.email, password: PASSWORD });
    expect(locked.status).toBe(401);
    await prisma.user.update({ where: { email: user.email }, data: { lockedUntil: null, failedLogins: 0 } });
    expect((await anon.post('/auth/login', { email: user.email, password: PASSWORD })).status).toBe(200);
  });

  it('rotates the session on login (the previous session token stops working)', async () => {
    const user = await registerUser(app);
    const first = await user.login(user.email);
    const oldCookie = cookieOf(first, 'kcp_sid').split(';')[0]!;
    const second = await user.login(user.email);
    const newCookie = cookieOf(second, 'kcp_sid').split(';')[0]!;
    expect(newCookie).not.toBe(oldCookie);
    const replay = await new Client(app).agent.get('/api/v1/auth/me').set('Cookie', oldCookie);
    expect(replay.status).toBe(401);
    expect((await user.get('/auth/me')).status).toBe(200);
  });

  it('revokes the session on logout', async () => {
    const user = await registerUser(app);
    const login = await user.login(user.email);
    const cookie = cookieOf(login, 'kcp_sid').split(';')[0]!;
    expect((await user.post('/auth/logout')).status).toBe(200);
    expect((await new Client(app).agent.get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('revokes every other session when the password changes', async () => {
    const a = await registerUser(app);
    const b = new Client(app);
    await b.refreshCsrf();
    expect((await b.login(a.email)).status).toBe(200);
    const changed = await a.post('/me/password', { currentPassword: PASSWORD, newPassword: 'Another-Secret-77' });
    expect(changed.status).toBe(200);
    expect((await b.get('/auth/me')).status).toBe(401);
    await a.refreshCsrf();
    expect((await a.get('/auth/me')).status).toBe(200);
    const wrong = await a.post('/me/password', { currentPassword: 'bad-current-1', newPassword: 'Third-Secret-88' });
    expect(wrong.status).toBe(400);
  });

  it('supports the forgot/reset flow with a single-use token and revokes sessions', async () => {
    const user = await registerUser(app);
    mailer.sent = [];
    const anon = new Client(app);
    await anon.refreshCsrf();
    expect((await anon.post('/auth/forgot-password', { email: user.email })).status).toBe(200);
    expect((await anon.post('/auth/forgot-password', { email: uniqueEmail() })).status).toBe(200); // same answer
    expect(mailer.sent).toHaveLength(1);
    const token = /token=([\w-]+)/.exec(mailer.sent[0]!.text)![1]!;
    expect((await anon.post('/auth/reset-password', { token, password: 'Brand-New-Secret-5' })).status).toBe(200);
    expect((await anon.post('/auth/reset-password', { token, password: 'Brand-New-Secret-6' })).status).toBe(400);
    expect((await user.get('/auth/me')).status).toBe(401); // old session revoked
    const again = new Client(app);
    await again.refreshCsrf();
    expect((await again.login(user.email, 'Brand-New-Secret-5')).status).toBe(200);
  });

  it('blocks unauthenticated access to protected routes', async () => {
    const anon = new Client(app);
    expect((await anon.get('/auth/me')).status).toBe(401);
    expect((await anon.get('/notifications')).status).toBe(401);
    expect((await anon.get('/orgs/123e4567-e89b-12d3-a456-426614174000')).status).toBe(401);
    expect((await anon.get('/platform/orgs')).status).toBe(401);
  });
});
