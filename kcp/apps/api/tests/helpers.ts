import type { OrgRole, OrgType } from '@kcp/shared';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import type { MailMessage, Mailer } from '../src/mail/mailer.js';
import { ensureReferenceData } from '../src/seed/reference.js';
import type { StorageProvider } from '../src/storage/storage.js';

export const HAS_DB = Boolean(process.env.TEST_DATABASE_URL);
export const PASSWORD = 'Correct-Horse-9';

export class CaptureMailer implements Mailer {
  readonly kind = 'console' as const;
  sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

export class MemoryStorage implements StorageProvider {
  files = new Map<string, Buffer>();
  async put(key: string, data: Buffer): Promise<void> {
    this.files.set(key, data);
  }
  async get(key: string): Promise<Buffer> {
    const data = this.files.get(key);
    if (!data) throw new Error('missing');
    return data;
  }
  async delete(key: string): Promise<void> {
    this.files.delete(key);
  }
}

export function buildTestApp(overrides: Record<string, string> = {}) {
  const env = parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL,
    SESSION_SECRET: `test-secret-${'x'.repeat(32)}`,
    RATE_LIMIT_ENABLED: 'false',
    UPLOAD_MAX_MB: '1',
    ...overrides,
  });
  const mailer = new CaptureMailer();
  const storage = new MemoryStorage();
  return { app: createApp(env, { mailer, storage }), mailer, storage, env };
}
export type TestApp = ReturnType<typeof buildTestApp>['app'];

export async function resetDb(): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
  await ensureReferenceData(prisma);
}

/** Cookie-aware API client that handles the CSRF double-submit protocol. */
export class Client {
  readonly agent: ReturnType<typeof request.agent>;
  csrf = '';
  userId = '';
  email = '';

  constructor(readonly app: TestApp) {
    this.agent = request.agent(app);
  }

  async refreshCsrf(): Promise<void> {
    const res = await this.agent.get('/api/v1/auth/csrf');
    this.csrf = res.body.csrfToken;
  }
  get(path: string) {
    return this.agent.get(`/api/v1${path}`);
  }
  post(path: string, body?: object) {
    return this.agent.post(`/api/v1${path}`).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
  patch(path: string, body?: object) {
    return this.agent.patch(`/api/v1${path}`).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
  delete(path: string) {
    return this.agent.delete(`/api/v1${path}`).set('X-CSRF-Token', this.csrf);
  }
  upload(path: string, fields: Record<string, string>, file: { name: string; data: Buffer; type?: string }) {
    let req = this.agent.post(`/api/v1${path}`).set('X-CSRF-Token', this.csrf);
    for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
    return req.attach('file', file.data, { filename: file.name, contentType: file.type ?? 'application/octet-stream' });
  }
  async login(email: string, password = PASSWORD) {
    const res = await this.post('/auth/login', { email, password });
    await this.refreshCsrf();
    return res;
  }
}

let counter = 0;
export const uniqueEmail = (prefix = 'user'): string => `${prefix}${Date.now()}${counter++}@test.kcp.local`;

export async function registerUser(app: TestApp, name = 'Test User'): Promise<Client> {
  const client = new Client(app);
  await client.refreshCsrf();
  client.email = uniqueEmail();
  const res = await client.post('/auth/register', { name, email: client.email, password: PASSWORD });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  client.userId = res.body.user.id;
  await client.refreshCsrf();
  return client;
}

export interface World {
  orgId: string;
  clients: Record<string, Client>;
}

/** Creates an organization through the API (first key = owner, ORG_ADMIN) and attaches other members. */
export async function createWorld(
  app: TestApp,
  type: OrgType,
  members: Record<string, OrgRole[]>,
  orgName = 'Organisation de test',
): Promise<World> {
  const names = Object.keys(members);
  const clients: Record<string, Client> = {};
  for (const name of names) clients[name] = await registerUser(app, name);
  const owner = clients[names[0]!]!;
  const res = await owner.post('/orgs', { name: orgName, type });
  if (res.status !== 201) throw new Error(`org creation failed: ${res.status} ${JSON.stringify(res.body)}`);
  const orgId: string = res.body.organization.id;
  for (const name of names.slice(1)) {
    await prisma.membership.create({
      data: { userId: clients[name]!.userId, organizationId: orgId, roles: members[name]! },
    });
  }
  return { orgId, clients };
}

export async function globalTemplateId(client: Client, orgId: string): Promise<string> {
  const res = await client.get(`/orgs/${orgId}/templates`);
  return res.body.items.find((t: { isGlobal: boolean }) => t.isGlobal).id;
}

export const inDays = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString();
