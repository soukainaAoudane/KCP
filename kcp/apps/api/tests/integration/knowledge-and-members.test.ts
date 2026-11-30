import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { HAS_DB, buildTestApp, createWorld, globalTemplateId, inDays, registerUser, resetDb, type Client } from '../helpers.js';

const { app } = buildTestApp();

describe.skipIf(!HAS_DB)('knowledge library, roles and membership', () => {
  let orgId: string;
  let admin: Client, manager: Client, trans: Client, succ: Client, collab: Client;
  let categories: { id: string; name: string }[];
  const a = () => `/orgs/${orgId}`;

  beforeAll(async () => {
    await resetDb();
    const w = await createWorld(app, 'ASSOCIATION', {
      admin: ['ORG_ADMIN'], manager: ['MANAGER'], trans: ['TRANSMITTER'], succ: ['SUCCESSOR'], collab: ['COLLABORATOR'],
    });
    orgId = w.orgId;
    ({ admin, manager, trans, succ, collab } = w.clients as Record<'admin' | 'manager' | 'trans' | 'succ' | 'collab', Client>);
    categories = (await admin.get(`${a()}/categories`)).body.items;
  });

  it('creates the generic and association categories at onboarding', () => {
    expect(categories).toHaveLength(14);
    expect(categories.map((c) => c.name)).toContain('Partenariats et sponsors');
    expect(categories.map((c) => c.name)).toContain('Procédures');
  });

  it('supports CRUD with history, archive/restore, search, filters, sort and pagination', async () => {
    const [procedures, contacts] = [categories.find((c) => c.name === 'Procédures')!, categories.find((c) => c.name === 'Contacts')!];
    const created = await trans.post(`${a()}/knowledge`, {
      title: 'Procédure de réservation de salle', description: 'Demander 3 semaines avant.', categoryId: procedures.id,
      priority: 'HIGH', tags: ['salle', 'logistique'],
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    await trans.post(`${a()}/knowledge`, { title: 'Contact imprimerie', description: 'Devis annuel', categoryId: contacts.id, priority: 'LOW', tags: ['partenaire'] });
    for (let i = 0; i < 3; i += 1) {
      await trans.post(`${a()}/knowledge`, { title: `Fiche ${i}`, description: 'x', categoryId: procedures.id });
    }

    expect((await trans.get(`${a()}/knowledge?q=imprimerie`)).body.total).toBe(1);
    expect((await trans.get(`${a()}/knowledge?q=SALLE`)).body.total).toBe(1); // case-insensitive
    expect((await trans.get(`${a()}/knowledge?categoryId=${contacts.id}`)).body.total).toBe(1);
    expect((await trans.get(`${a()}/knowledge?priority=HIGH`)).body.total).toBe(1);
    expect((await trans.get(`${a()}/knowledge?tag=logistique`)).body.total).toBe(1);
    const page = (await trans.get(`${a()}/knowledge?pageSize=2&page=2&sort=title&order=asc`)).body;
    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(5);

    const updated = await trans.patch(`${a()}/knowledge/${id}`, { description: 'Demander 4 semaines avant.', changeSummary: 'Délai allongé' });
    expect(updated.status).toBe(200);
    expect(updated.body.version).toBe(2);
    const revisions = (await trans.get(`${a()}/knowledge/${id}/revisions`)).body.items;
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({ version: 1, description: 'Demander 3 semaines avant.', changeSummary: 'Délai allongé' });
    const noop = await trans.patch(`${a()}/knowledge/${id}`, { title: 'Procédure de réservation de salle' });
    expect(noop.body.version).toBe(2);

    // archive: managers only; hidden from the default list, visible with archived=true, restorable
    expect((await trans.post(`${a()}/knowledge/${id}/archive`)).status).toBe(403);
    expect((await manager.post(`${a()}/knowledge/${id}/archive`)).status).toBe(200);
    expect((await trans.get(`${a()}/knowledge?q=salle`)).body.total).toBe(0);
    expect((await trans.get(`${a()}/knowledge?archived=true`)).body.total).toBe(1);
    expect((await trans.patch(`${a()}/knowledge/${id}`, { title: 'Nouveau titre' })).status).toBe(409);
    expect((await manager.post(`${a()}/knowledge/${id}/restore`)).status).toBe(200);
    expect((await trans.get(`${a()}/knowledge?q=salle`)).body.total).toBe(1);
  });

  it('warns (without blocking) when credentials seem to be stored in an entry', async () => {
    const res = await trans.post(`${a()}/knowledge`, {
      title: 'Accès serveur', description: 'password: Sup3rSecret!', categoryId: categories[0]!.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.warnings).toContain('mot de passe');
  });

  it('applies role permissions on the server', async () => {
    const body = { title: 'Fiche de test', description: '', categoryId: categories[0]!.id };
    expect((await collab.post(`${a()}/knowledge`, body)).status).toBe(403);
    expect((await succ.post(`${a()}/knowledge`, body)).status).toBe(403);
    expect((await collab.get(`${a()}/knowledge`)).status).toBe(200);
    expect((await collab.post(`${a()}/categories`, { name: 'Interdit' })).status).toBe(403);
    expect((await manager.post(`${a()}/categories`, { name: 'Catégorie personnalisée' })).status).toBe(201);
    expect((await manager.post(`${a()}/categories`, { name: 'Catégorie personnalisée' })).status).toBe(409);
    expect((await manager.patch(`${a()}`, { name: 'Renommée' })).status).toBe(403);
    expect((await admin.patch(`${a()}`, { name: 'Renommée', settings: { reminderDays: 5 } })).status).toBe(200);
    expect((await admin.get(`${a()}`)).body.settings.reminderDays).toBe(5);
    expect((await trans.get(`${a()}/audit`)).status).toBe(403);
    expect((await trans.get(`${a()}/plan`)).status).toBe(403);
    expect((await manager.get(`${a()}/plan`)).status).toBe(200);
  });

  it('applies knowledge visibility rules', async () => {
    const cat = categories[0]!.id;
    const restricted = (await trans.post(`${a()}/knowledge`, { title: 'Secret restreint', description: '', categoryId: cat, visibility: 'RESTRICTED' })).body.id;
    const handoverOnly = (await trans.post(`${a()}/knowledge`, { title: 'Réservé transmission', description: '', categoryId: cat, visibility: 'HANDOVER_ONLY' })).body.id;
    expect((await collab.get(`${a()}/knowledge/${restricted}`)).status).toBe(404);
    expect((await succ.get(`${a()}/knowledge/${restricted}`)).status).toBe(404);
    expect((await admin.get(`${a()}/knowledge/${restricted}`)).status).toBe(200);
    expect((await collab.get(`${a()}/knowledge?q=Secret restreint`)).body.total).toBe(0);
    expect((await succ.get(`${a()}/knowledge/${handoverOnly}`)).status).toBe(404);
    // linking the entry to a handover item the successor takes part in makes it visible to participants
    const tpl = await globalTemplateId(admin, orgId);
    const h = await admin.post(`${a()}/handovers`, {
      title: 'Passation', reason: 'COMMITTEE_RENEWAL', deadline: inDays(5), templateId: tpl,
      transmitterIds: [trans.userId], successorIds: [succ.userId],
    });
    const item = (await admin.get(`${a()}/handovers/${h.body.id}/items`)).body.items[0];
    expect((await trans.patch(`${a()}/items/${item.id}`, { knowledgeEntryId: handoverOnly })).status).toBe(200);
    expect((await succ.get(`${a()}/knowledge/${handoverOnly}`)).status).toBe(200);
    expect((await collab.get(`${a()}/knowledge/${handoverOnly}`)).status).toBe(404);
  });

  it('manages invitations, plan limits and the last-admin safeguard', async () => {
    const invitee = await registerUser(app, 'Invité');
    const res = await manager.post(`${a()}/invitations`, { email: invitee.email, roles: ['COLLABORATOR'] });
    expect(res.status).toBe(201);
    expect(res.body.devInviteLink).toContain('/invitations/accepter?token=');
    expect((await manager.post(`${a()}/invitations`, { email: uniqueAdmin(), roles: ['ORG_ADMIN'] })).status).toBe(403);
    const token = /token=([\w-]+)/.exec(res.body.devInviteLink)![1]!;
    const preview = await invitee.get(`/invitations/preview?token=${token}`);
    expect(preview.body.organizationName).toBe('Renommée');
    expect((await invitee.get('/invitations/preview?token=bogus')).status).toBe(404);
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(200);
    expect((await manager.post(`${a()}/invitations`, { email: invitee.email, roles: ['COLLABORATOR'] })).status).toBe(409); // already member

    // plan limit counts members + pending invitations
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: org.planId } });
    const members = await prisma.membership.count({ where: { organizationId: orgId, status: 'ACTIVE' } });
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { maxMembers: members } });
    try {
      const limited = await manager.post(`${a()}/invitations`, { email: `limit${Date.now()}@test.kcp.local`, roles: ['COLLABORATOR'] });
      expect(limited.status).toBe(409);
      expect(limited.body.error.code).toBe('PLAN_LIMIT_REACHED');
    } finally {
      await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { maxMembers: plan.maxMembers } });
    }

    // the organization must keep at least one active administrator
    const list = (await admin.get(`${a()}/members`)).body.items;
    const adminMember = list.find((m: { userId: string }) => m.userId === admin.userId);
    const demote = await admin.patch(`${a()}/members/${adminMember.id}`, { roles: ['MANAGER'] });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('LAST_ADMIN');
    expect((await admin.delete(`${a()}/members/${adminMember.id}`)).status).toBe(409);
    const managerMember = list.find((m: { userId: string }) => m.userId === manager.userId);
    expect((await manager.patch(`${a()}/members/${managerMember.id}`, { roles: ['ORG_ADMIN'] })).status).toBe(403);
    expect((await admin.patch(`${a()}/members/${managerMember.id}`, { roles: ['MANAGER', 'ORG_ADMIN'] })).status).toBe(200);
    expect((await admin.patch(`${a()}/members/${adminMember.id}`, { roles: ['MANAGER'] })).status).toBe(200);
  });

  it('refuses to remove a member who takes part in an active handover', async () => {
    const members = (await manager.get(`${a()}/members`)).body.items;
    const transMember = members.find((m: { userId: string }) => m.userId === trans.userId);
    // the earlier visibility test created a draft handover including trans
    const res = await manager.delete(`${a()}/members/${transMember.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MEMBER_IN_ACTIVE_HANDOVER');
  });
});

let seq = 0;
const uniqueAdmin = (): string => `wannabe${Date.now()}${seq++}@test.kcp.local`;
