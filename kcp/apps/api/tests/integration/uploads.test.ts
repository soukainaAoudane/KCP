import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { HAS_DB, buildTestApp, createWorld, globalTemplateId, inDays, resetDb, type Client } from '../helpers.js';

const { app, storage } = buildTestApp({ UPLOAD_MAX_MB: '1' });
const PDF = Buffer.from('%PDF-1.4\n%contenu de test\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe.skipIf(!HAS_DB)('file uploads and private downloads', () => {
  let orgId: string;
  let admin: Client, trans: Client, succ: Client, collab: Client;
  let entryId: string;
  const a = () => `/orgs/${orgId}`;

  beforeAll(async () => {
    await resetDb();
    const w = await createWorld(app, 'COMPANY', { admin: ['ORG_ADMIN'], trans: ['TRANSMITTER'], succ: ['SUCCESSOR'], collab: ['COLLABORATOR'] });
    orgId = w.orgId;
    ({ admin, trans, succ, collab } = w.clients as Record<'admin' | 'trans' | 'succ' | 'collab', Client>);
    const cat = (await admin.get(`${a()}/categories`)).body.items[0].id;
    entryId = (await admin.post(`${a()}/knowledge`, { title: 'Fiche avec pièces jointes', description: '', categoryId: cat })).body.id;
  });

  it('accepts a valid PDF and ignores the client-declared MIME type', async () => {
    const res = await admin.upload(`${a()}/attachments`, { entryId }, { name: 'guide.pdf', data: PDF, type: 'text/html' });
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/pdf');
    expect(res.body.sizeBytes).toBe(PDF.length);
  });

  it('rejects dangerous extensions, content mismatches, empty and oversized files', async () => {
    const cases: [string, Buffer, number][] = [
      ['virus.exe', PDF, 422],
      ['page.html', Buffer.from('<script>alert(1)</script>'), 422],
      ['image.svg', Buffer.from('<svg onload="alert(1)"/>'), 422],
      ['fake.pdf', PNG, 422],
      ['fake.png', PDF, 422],
      ['empty.pdf', Buffer.alloc(0), 422],
      ['big.pdf', Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]), 413],
    ];
    for (const [name, data, status] of cases) {
      const res = await admin.upload(`${a()}/attachments`, { entryId }, { name, data });
      expect(`${name} -> ${res.status}`).toBe(`${name} -> ${status}`);
    }
    expect((await admin.upload(`${a()}/attachments`, {}, { name: 'a.pdf', data: PDF })).status).toBe(400);
    expect((await admin.upload(`${a()}/attachments`, { entryId, itemId: entryId }, { name: 'a.pdf', data: PDF })).status).toBe(400);
  });

  it('sanitizes file names and stores files under non-guessable private keys', async () => {
    const res = await admin.upload(`${a()}/attachments`, { entryId }, { name: '../../etc/evil.pdf', data: PDF });
    expect(res.status).toBe(201);
    expect(res.body.originalName).toBe('evil.pdf');
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.storageKey).toMatch(new RegExp(`^${orgId}/[0-9a-f]{32}$`));
    expect(storage.files.has(row.storageKey)).toBe(true);
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('serves downloads only through the authorized endpoint with safe headers', async () => {
    const up = await admin.upload(`${a()}/attachments`, { entryId }, { name: 'été.pdf', data: PDF });
    const res = await admin.get(`${a()}/attachments/${up.body.id}/download`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toMatch(/no-store/);
    const anon = await request(app).get(`/api/v1${a()}/attachments/${up.body.id}/download`);
    expect(anon.status).toBe(401);
  });

  it('enforces who may upload, read and delete', async () => {
    expect((await collab.upload(`${a()}/attachments`, { entryId }, { name: 'x.pdf', data: PDF })).status).toBe(403);
    const mine = await trans.post(`${a()}/knowledge`, {
      title: 'Fiche du transmetteur', description: '', categoryId: (await admin.get(`${a()}/categories`)).body.items[0].id, visibility: 'RESTRICTED',
    });
    const up = await trans.upload(`${a()}/attachments`, { entryId: mine.body.id }, { name: 'priv.pdf', data: PDF });
    expect(up.status).toBe(201);
    // RESTRICTED entry: neither the collaborator nor the successor can download its files
    expect((await collab.get(`${a()}/attachments/${up.body.id}/download`)).status).toBe(404);
    expect((await succ.get(`${a()}/attachments/${up.body.id}/download`)).status).toBe(404);
    expect((await admin.get(`${a()}/attachments/${up.body.id}/download`)).status).toBe(200);
    expect((await collab.delete(`${a()}/attachments/${up.body.id}`)).status).toBe(403);
    expect((await trans.delete(`${a()}/attachments/${up.body.id}`)).status).toBe(200);
    expect([...storage.files.keys()].some((k) => k.endsWith(up.body.id))).toBe(false);
  });

  it('locks item attachments once the item is submitted', async () => {
    const tpl = await globalTemplateId(admin, orgId);
    const h = await admin.post(`${a()}/handovers`, {
      title: 'Pièces jointes', reason: 'OTHER', deadline: inDays(9), templateId: tpl,
      transmitterIds: [trans.userId], successorIds: [succ.userId],
    });
    await admin.post(`${a()}/handovers/${h.body.id}/start`);
    const item = (await admin.get(`${a()}/handovers/${h.body.id}/items`)).body.items[0];
    expect((await succ.upload(`${a()}/attachments`, { itemId: item.id }, { name: 's.pdf', data: PDF })).status).toBe(403);
    const ok = await trans.upload(`${a()}/attachments`, { itemId: item.id }, { name: 'preuve.pdf', data: PDF });
    expect(ok.status).toBe(201);
    // attachment counts as submission material (no text content needed)
    expect((await trans.post(`${a()}/items/${item.id}/transition`, { to: 'SUBMITTED' })).status).toBe(200);
    expect((await trans.upload(`${a()}/attachments`, { itemId: item.id }, { name: 'tard.pdf', data: PDF })).status).toBe(409);
    expect((await succ.get(`${a()}/attachments/${ok.body.id}/download`)).status).toBe(200);
  });

  it('enforces the plan storage quota', async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const starter = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: org.planId } });
    await prisma.subscriptionPlan.update({ where: { id: starter.id }, data: { maxStorageMb: 0 } });
    try {
      const res = await admin.upload(`${a()}/attachments`, { entryId }, { name: 'quota.pdf', data: PDF });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PLAN_LIMIT_REACHED');
    } finally {
      await prisma.subscriptionPlan.update({ where: { id: starter.id }, data: { maxStorageMb: starter.maxStorageMb } });
    }
  });
});
