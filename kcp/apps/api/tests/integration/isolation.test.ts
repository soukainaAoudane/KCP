import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { HAS_DB, buildTestApp, createWorld, globalTemplateId, inDays, registerUser, resetDb, uniqueEmail, type Client, type World } from '../helpers.js';

const { app } = buildTestApp();
const PDF = Buffer.from('%PDF-1.4\n%KCP isolation test\n');
const FOREIGN_UUID = '123e4567-e89b-12d3-a456-426614174000';

describe.skipIf(!HAS_DB)('tenant isolation: no organization can reach another organization’s data', () => {
  let A: World, B: World;
  let ownerA: Client, trA: Client, suA: Client, ownerB: Client;
  const ids = {} as Record<'entry' | 'category' | 'handover' | 'item' | 'attachmentEntry' | 'attachmentItem' | 'member' | 'invitation' | 'comment', string>;

  beforeAll(async () => {
    await resetDb();
    A = await createWorld(app, 'COMPANY', { ownerA: ['ORG_ADMIN'], trA: ['TRANSMITTER'], suA: ['SUCCESSOR'] }, 'Organisation A');
    B = await createWorld(app, 'ASSOCIATION', { ownerB: ['ORG_ADMIN'], other: ['MANAGER'] }, 'Organisation B');
    ({ ownerA, trA, suA } = A.clients as Record<'ownerA' | 'trA' | 'suA', Client>);
    ownerB = B.clients.ownerB!;
    const a = `/orgs/${A.orgId}`;

    const cats = await ownerA.get(`${a}/categories`);
    ids.category = cats.body.items[0].id;
    const entry = await ownerA.post(`${a}/knowledge`, { title: 'Procédure interne A', description: 'Confidentiel A', categoryId: ids.category });
    ids.entry = entry.body.id;
    ids.attachmentEntry = (await ownerA.upload(`${a}/attachments`, { entryId: ids.entry }, { name: 'a.pdf', data: PDF })).body.id;

    const tpl = await globalTemplateId(ownerA, A.orgId);
    const handover = await ownerA.post(`${a}/handovers`, {
      title: 'Transmission A', reason: 'ROLE_CHANGE', deadline: inDays(9), templateId: tpl,
      transmitterIds: [trA.userId], successorIds: [suA.userId], supervisorIds: [ownerA.userId],
    });
    ids.handover = handover.body.id;
    await ownerA.post(`${a}/handovers/${ids.handover}/start`);
    ids.item = (await ownerA.get(`${a}/handovers/${ids.handover}/items`)).body.items[0].id;
    ids.attachmentItem = (await trA.upload(`${a}/attachments`, { itemId: ids.item }, { name: 'item.pdf', data: PDF })).body.id;
    ids.comment = (await trA.post(`${a}/items/${ids.item}/comments`, { body: 'Commentaire A' })).body.id;
    ids.member = (await ownerA.get(`${a}/members`)).body.items.find((m: { userId: string }) => m.userId === trA.userId).id;
    ids.invitation = (await ownerA.post(`${a}/invitations`, { email: uniqueEmail('invitee'), roles: ['COLLABORATOR'] })).body.id;
  });

  it('answers 404 to a non-member on every organization A route', async () => {
    const a = `/orgs/${A.orgId}`;
    const gets = [
      '', '/members', '/invitations', '/plan', '/categories', '/templates', '/knowledge', `/knowledge/${ids.entry}`,
      `/knowledge/${ids.entry}/revisions`, '/handovers', `/handovers/${ids.handover}`, `/handovers/${ids.handover}/items`,
      `/handovers/${ids.handover}/history`, `/handovers/${ids.handover}/report`, '/items', `/items/${ids.item}`,
      `/items/${ids.item}/comments`, `/attachments/${ids.attachmentEntry}/download`, `/attachments/${ids.attachmentItem}/download`,
      '/audit', '/dashboard',
    ];
    for (const path of gets) {
      const res = await ownerB.get(`${a}${path}`);
      expect(`${path} -> ${res.status}`).toBe(`${path} -> 404`);
    }
    const writes: [string, string, object?][] = [
      ['post', '/knowledge', { title: 'Intrusion', description: '', categoryId: ids.category }],
      ['patch', `/knowledge/${ids.entry}`, { title: 'Piraté' }],
      ['post', `/knowledge/${ids.entry}/archive`],
      ['post', '/handovers', { title: 'Intrusion', reason: 'OTHER', deadline: inDays(3), transmitterIds: [ownerB.userId], successorIds: [B.clients.other!.userId] }],
      ['post', `/handovers/${ids.handover}/complete`, {}],
      ['post', `/handovers/${ids.handover}/cancel`, {}],
      ['patch', `/items/${ids.item}`, { content: 'Piraté' }],
      ['post', `/items/${ids.item}/transition`, { to: 'SUBMITTED' }],
      ['post', `/items/${ids.item}/comments`, { body: 'Intrusion' }],
      ['patch', `/members/${ids.member}`, { roles: ['ORG_ADMIN'] }],
      ['delete', `/members/${ids.member}`],
      ['delete', `/invitations/${ids.invitation}`],
      ['delete', `/attachments/${ids.attachmentEntry}`],
      ['post', '/invitations', { email: uniqueEmail(), roles: ['ORG_ADMIN'] }],
    ];
    for (const [method, path, body] of writes) {
      const res = await (ownerB as unknown as Record<string, (p: string, b?: object) => Promise<{ status: number }>>)[method]!(`${a}${path}`, body);
      expect(`${method} ${path} -> ${res.status}`).toBe(`${method} ${path} -> 404`);
    }
  });

  it('refuses organization A object ids addressed through organization B (IDOR)', async () => {
    const b = `/orgs/${B.orgId}`;
    for (const path of [
      `/knowledge/${ids.entry}`, `/knowledge/${ids.entry}/revisions`, `/handovers/${ids.handover}`,
      `/handovers/${ids.handover}/items`, `/handovers/${ids.handover}/report`, `/handovers/${ids.handover}/history`,
      `/items/${ids.item}`, `/items/${ids.item}/comments`,
      `/attachments/${ids.attachmentEntry}/download`, `/attachments/${ids.attachmentItem}/download`,
    ]) {
      const res = await ownerB.get(`${b}${path}`);
      expect(`${path} -> ${res.status}`).toBe(`${path} -> 404`);
    }
    expect((await ownerB.patch(`${b}/knowledge/${ids.entry}`, { title: 'Piraté' })).status).toBe(404);
    expect((await ownerB.post(`${b}/items/${ids.item}/transition`, { to: 'SUBMITTED' })).status).toBe(404);
    expect((await ownerB.post(`${b}/items/${ids.item}/comments`, { body: 'x' })).status).toBe(404);
    expect((await ownerB.delete(`${b}/attachments/${ids.attachmentItem}`)).status).toBe(404);
    expect((await ownerB.patch(`${b}/members/${ids.member}`, { roles: ['ORG_ADMIN'] })).status).toBe(404);
    expect((await ownerB.delete(`${b}/invitations/${ids.invitation}`)).status).toBe(404);
  });

  it('refuses to attach foreign objects when writing inside one’s own organization', async () => {
    const b = `/orgs/${B.orgId}`;
    const foreignCategory = await ownerB.post(`${b}/knowledge`, { title: 'Catégorie étrangère', description: '', categoryId: ids.category });
    expect(foreignCategory.status).toBe(400);
    const foreignOwner = await ownerB.post(`${b}/knowledge`, { title: 'Propriétaire étranger', description: '', ownerId: trA.userId, categoryId: (await ownerB.get(`${b}/categories`)).body.items[0].id });
    expect(foreignOwner.status).toBe(400);
    const foreignParticipants = await ownerB.post(`${b}/handovers`, {
      title: 'Participants étrangers', reason: 'OTHER', deadline: inDays(5), transmitterIds: [trA.userId], successorIds: [suA.userId],
    });
    expect(foreignParticipants.status).toBe(400);
    expect(foreignParticipants.body.error.code).toBe('INVALID_PARTICIPANT');
    expect((await ownerB.upload(`${b}/attachments`, { entryId: ids.entry }, { name: 'x.pdf', data: PDF })).status).toBe(404);
    expect((await ownerB.upload(`${b}/attachments`, { itemId: ids.item }, { name: 'x.pdf', data: PDF })).status).toBe(404);
  });

  it('never shows another organization’s notifications and cannot mark them read', async () => {
    const listB = await ownerB.get('/notifications');
    expect(listB.status).toBe(200);
    expect(listB.body.items.every((n: { organizationId: string }) => n.organizationId !== A.orgId)).toBe(true);
    const mine = await trA.get('/notifications');
    const target = mine.body.items[0];
    expect(target).toBeDefined();
    const res = await ownerB.post(`/notifications/${target.id}/read`);
    expect(res.body.updated).toBe(0);
    const stillUnread = await prisma.notification.findUnique({ where: { id: target.id } });
    expect(stillUnread?.readAt).toBeNull();
  });

  it('gives platform administrators no implicit access to tenant data', async () => {
    const platform = await registerUser(app, 'Plateforme');
    await prisma.user.update({ where: { id: platform.userId }, data: { isPlatformAdmin: true } });
    await platform.login(platform.email);
    expect((await platform.get('/platform/orgs')).status).toBe(200);
    expect((await platform.get(`/orgs/${A.orgId}`)).status).toBe(404);
    expect((await platform.get(`/orgs/${A.orgId}/knowledge`)).status).toBe(404);
    expect((await ownerB.get('/platform/orgs')).status).toBe(403);
  });

  it('cuts off suspended or removed members immediately', async () => {
    const a = `/orgs/${A.orgId}`;
    expect((await suA.get(`${a}/handovers`)).status).toBe(200);
    await prisma.membership.updateMany({ where: { userId: suA.userId, organizationId: A.orgId }, data: { status: 'SUSPENDED' } });
    expect((await suA.get(`${a}/handovers`)).status).toBe(404);
    expect((await suA.get('/notifications')).body.items.every((n: { organizationId: string }) => n.organizationId !== A.orgId)).toBe(true);
    await prisma.membership.updateMany({ where: { userId: suA.userId, organizationId: A.orgId }, data: { status: 'ACTIVE' } });
  });

  it('binds invitations to the invited e-mail address', async () => {
    const invitee = await registerUser(app, 'Invitée');
    const created = await ownerA.post(`/orgs/${A.orgId}/invitations`, { email: invitee.email, roles: ['COLLABORATOR'] });
    expect(created.status).toBe(201);
    const token = /token=([\w-]+)/.exec(created.body.devInviteLink)![1]!;
    expect((await ownerB.post('/invitations/accept', { token })).status).toBe(403);
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(200);
    expect((await invitee.get(`/orgs/${A.orgId}/knowledge`)).status).toBe(200);
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(404);
  });

  it('treats malformed identifiers as not found', async () => {
    expect((await ownerB.get('/orgs/not-a-uuid')).status).toBe(404);
    expect((await ownerA.get(`/orgs/${A.orgId}/knowledge/not-a-uuid`)).status).toBe(404);
    expect((await ownerA.get(`/orgs/${A.orgId}/knowledge/${FOREIGN_UUID}`)).status).toBe(404);
  });
});
