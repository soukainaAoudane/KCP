import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { HAS_DB, buildTestApp, createWorld, globalTemplateId, inDays, resetDb, type Client } from '../helpers.js';

const { app } = buildTestApp();

describe.skipIf(!HAS_DB)('handover workflow (end to end through the HTTP API)', () => {
  let orgId: string;
  let admin: Client, trans: Client, succ: Client, collab: Client;
  let templateId: string;
  const base = () => `/orgs/${orgId}`;

  const newHandover = async (extra: object = {}) => {
    const res = await admin.post(`${base()}/handovers`, {
      title: 'Transfert du poste de développeur', description: 'Test', reason: 'EMPLOYEE_DEPARTURE', priority: 'HIGH',
      deadline: inDays(10), templateId, transmitterIds: [trans.userId], successorIds: [succ.userId],
      supervisorIds: [admin.userId], ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };
  const items = async (hid: string) => (await admin.get(`${base()}/handovers/${hid}/items`)).body.items as { id: string; status: string; isMandatory: boolean; title: string }[];

  beforeAll(async () => {
    await resetDb();
    const world = await createWorld(app, 'COMPANY', {
      admin: ['ORG_ADMIN'], trans: ['TRANSMITTER'], succ: ['SUCCESSOR'], collab: ['COLLABORATOR'],
    });
    orgId = world.orgId;
    ({ admin, trans, succ, collab } = world.clients as Record<'admin' | 'trans' | 'succ' | 'collab', Client>);
    templateId = await globalTemplateId(admin, orgId);
  });

  it('creates a draft from a template with participants and items, then refuses to start an empty one', async () => {
    const hid = await newHandover();
    const detail = await admin.get(`${base()}/handovers/${hid}`);
    expect(detail.body.status).toBe('DRAFT');
    expect(detail.body.participants).toHaveLength(3);
    expect(detail.body.progress.total).toBe(7);
    const empty = await newHandover({ templateId: undefined, title: 'Sans éléments' });
    const start = await admin.post(`${base()}/handovers/${empty}/start`);
    expect(start.status).toBe(409);
    expect(start.body.error.code).toBe('NOT_READY');
  });

  it('rejects the same person as transmitter and successor, and non-members', async () => {
    const same = await admin.post(`${base()}/handovers`, {
      title: 'Conflit de rôles', reason: 'OTHER', deadline: inDays(5),
      transmitterIds: [trans.userId], successorIds: [trans.userId],
    });
    expect(same.status).toBe(400);
    const stranger = await admin.post(`${base()}/handovers`, {
      title: 'Participant inconnu', reason: 'OTHER', deadline: inDays(5),
      transmitterIds: ['123e4567-e89b-12d3-a456-426614174000'], successorIds: [succ.userId],
    });
    expect(stranger.status).toBe(400);
    expect(stranger.body.error.code).toBe('INVALID_PARTICIPANT');
  });

  it('enforces permissions on creation and visibility', async () => {
    const res = await collab.post(`${base()}/handovers`, {
      title: 'Interdit', reason: 'OTHER', deadline: inDays(5), transmitterIds: [trans.userId], successorIds: [succ.userId],
    });
    expect(res.status).toBe(403);
  });

  it('runs the full item cycle: submit → clarify → respond → validate', async () => {
    const hid = await newHandover();
    expect((await admin.post(`${base()}/handovers/${hid}/start`)).status).toBe(200);
    const [item] = await items(hid);
    const t = (c: Client, body: object) => c.post(`${base()}/items/${item!.id}/transition`, body);

    // not visible to a non-participant collaborator
    expect((await collab.get(`${base()}/items/${item!.id}`)).status).toBe(404);
    // the successor cannot submit; the transmitter cannot submit an empty item
    expect((await t(succ, { to: 'SUBMITTED' })).status).toBe(403);
    const empty = await t(trans, { to: 'SUBMITTED' });
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('SUBMISSION_EMPTY');

    expect((await trans.patch(`${base()}/items/${item!.id}`, { content: 'Périmètre : portail clients.' })).status).toBe(200);
    const submitted = await t(trans, { to: 'SUBMITTED' });
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe('SUBMITTED');

    // transmitter cannot validate; content is frozen while submitted
    expect((await t(trans, { to: 'VALIDATED' })).status).toBe(403);
    expect((await trans.patch(`${base()}/items/${item!.id}`, { content: 'modif' })).status).toBe(409);

    // clarification needs a comment
    const noComment = await t(succ, { to: 'NEEDS_CLARIFICATION' });
    expect(noComment.status).toBe(422);
    expect(noComment.body.error.code).toBe('COMMENT_REQUIRED');
    const clarified = await t(succ, { to: 'NEEDS_CLARIFICATION', comment: 'Précisez les décisions déléguées.' });
    expect(clarified.body.status).toBe('NEEDS_CLARIFICATION');

    // the transmitter answers (resubmits with a comment)
    expect((await trans.patch(`${base()}/items/${item!.id}`, { content: 'Périmètre + décisions déléguées.' })).status).toBe(200);
    expect((await t(trans, { to: 'SUBMITTED', comment: 'Ajouté.' })).body.status).toBe('SUBMITTED');
    const comments = await succ.get(`${base()}/items/${item!.id}/comments`);
    expect(comments.body.items.map((c: { kind: string }) => c.kind)).toEqual(['CLARIFICATION_REQUEST', 'RESPONSE']);

    const validated = await t(succ, { to: 'VALIDATED' });
    expect(validated.body.status).toBe('VALIDATED');
    expect((await t(succ, { to: 'VALIDATED' })).status).toBe(409);
    expect((await trans.patch(`${base()}/items/${item!.id}`, { content: 'après validation' })).status).toBe(409);

    // timeline stored actor + transitions
    const detail = await succ.get(`${base()}/items/${item!.id}`);
    expect(detail.body.events.map((e: { to: string }) => e.to)).toEqual(['SUBMITTED', 'NEEDS_CLARIFICATION', 'SUBMITTED', 'VALIDATED']);
    expect(detail.body.events.every((e: { actor: { id: string } }) => !!e.actor.id)).toBe(true);
  });

  it('blocks items with a mandatory reason and unblocks them', async () => {
    const hid = await newHandover();
    await admin.post(`${base()}/handovers/${hid}/start`);
    const [item] = await items(hid);
    expect((await trans.post(`${base()}/items/${item!.id}/transition`, { to: 'IN_PROGRESS' })).status).toBe(200);
    const noReason = await trans.post(`${base()}/items/${item!.id}/transition`, { to: 'BLOCKED' });
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const blocked = await trans.post(`${base()}/items/${item!.id}/transition`, { to: 'BLOCKED', blockedReason: 'Accès manquant' });
    expect(blocked.body.blockedReason).toBe('Accès manquant');
    expect((await trans.post(`${base()}/items/${item!.id}/transition`, { to: 'IN_PROGRESS' })).body.blockedReason).toBeNull();
  });

  it('prevents completion with unvalidated mandatory items unless a justified exception is recorded', async () => {
    const hid = await newHandover();
    await admin.post(`${base()}/handovers/${hid}/start`);
    const list = await items(hid);
    const first = list[0]!;
    await trans.patch(`${base()}/items/${first.id}`, { content: 'ok' });
    await trans.post(`${base()}/items/${first.id}/transition`, { to: 'SUBMITTED' });
    await succ.post(`${base()}/items/${first.id}/transition`, { to: 'VALIDATED' });

    const mandatory = list.filter((i) => i.isMandatory).length;
    const refused = await admin.post(`${base()}/handovers/${hid}/complete`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('MANDATORY_ITEMS_NOT_VALIDATED');
    expect(refused.body.error.details.unvalidatedMandatory).toBe(mandatory - 1);

    expect((await trans.post(`${base()}/handovers/${hid}/complete`, {})).status).toBe(403);
    expect((await admin.post(`${base()}/handovers/${hid}/complete`, { exception: { reason: 'court' } })).status).toBe(400);
    const done = await admin.post(`${base()}/handovers/${hid}/complete`, {
      exception: { reason: 'Le successeur a déjà repris le projet ; éléments restants traités hors outil.' },
    });
    expect(done.status).toBe(200);
    expect(done.body.withException).toBe(true);
    const detail = await admin.get(`${base()}/handovers/${hid}`);
    expect(detail.body.status).toBe('COMPLETED');
    expect(detail.body.exceptions).toHaveLength(1);

    // terminal: nothing moves any more
    const after = await trans.post(`${base()}/items/${first.id}/transition`, { to: 'IN_PROGRESS' });
    expect(after.status).toBe(409);
    expect((await admin.post(`${base()}/handovers/${hid}/cancel`, {})).status).toBe(409);
  });

  it('completes cleanly when everything is validated and produces a faithful final report', async () => {
    const hid = await newHandover();
    await admin.post(`${base()}/handovers/${hid}/start`);
    const list = await items(hid);
    for (const [index, item] of list.entries()) {
      await trans.patch(`${base()}/items/${item.id}`, { content: `Contenu ${index}` });
      await trans.post(`${base()}/items/${item.id}/transition`, { to: 'SUBMITTED' });
    }
    // one clarification round on the second item
    await succ.post(`${base()}/items/${list[1]!.id}/transition`, { to: 'NEEDS_CLARIFICATION', comment: 'Plus de détails svp' });
    await trans.post(`${base()}/items/${list[1]!.id}/transition`, { to: 'SUBMITTED', comment: 'Voilà' });
    expect((await admin.post(`${base()}/handovers/${hid}/submit-review`)).status).toBe(200);
    for (const item of list) await succ.post(`${base()}/items/${item.id}/transition`, { to: 'VALIDATED' });
    const done = await admin.post(`${base()}/handovers/${hid}/complete`, {});
    expect(done.status).toBe(200);
    expect(done.body.withException).toBe(false);

    const report = (await admin.get(`${base()}/handovers/${hid}/report`)).body;
    expect(report.isFinal).toBe(true);
    expect(report.totals).toMatchObject({ items: 7, validatedItems: 7, incompleteItems: 0, percent: 100, clarificationRequests: 1 });
    expect(report.exceptions).toEqual([]);
    expect(report.participants).toHaveLength(3);
    expect(report.handover.completedAt).toBeTruthy();
    expect(report.items.find((i: { title: string }) => i.title === list[1]!.title).clarifications).toBe(1);
    // participants can read the report; an unrelated collaborator cannot
    expect((await succ.get(`${base()}/handovers/${hid}/report`)).status).toBe(200);
    expect((await collab.get(`${base()}/handovers/${hid}/report`)).status).toBe(404);
  });

  it('cancels a handover once and records it', async () => {
    const hid = await newHandover();
    expect((await admin.post(`${base()}/handovers/${hid}/cancel`, { reason: 'Départ reporté' })).body.status).toBe('CANCELLED');
    expect((await admin.post(`${base()}/handovers/${hid}/cancel`, {})).status).toBe(409);
    expect((await admin.post(`${base()}/handovers/${hid}/start`)).status).toBe(409);
  });

  it('delivers in-app notifications and keeps an audit trail only managers can read', async () => {
    const notes = await succ.get('/notifications');
    expect(notes.body.items.some((n: { type: string }) => n.type === 'ITEM_SUBMITTED')).toBe(true);
    const mine = await trans.get('/notifications');
    expect(mine.body.items.some((n: { type: string }) => n.type === 'CLARIFICATION_REQUESTED')).toBe(true);
    expect((await trans.post('/notifications/read-all')).status).toBe(200);
    expect((await trans.get('/notifications/unread-count')).body.unread).toBe(0);

    const audit = await admin.get(`${base()}/audit?pageSize=100`);
    const actions = new Set(audit.body.items.map((a: { action: string }) => a.action));
    for (const a of ['handover.created', 'handover.started', 'item.submitted', 'item.clarification_requested', 'item.resubmitted', 'item.validated', 'handover.completed']) {
      expect(actions.has(a)).toBe(true);
    }
    expect((await trans.get(`${base()}/audit`)).status).toBe(403);
    expect((await collab.get(`${base()}/audit`)).status).toBe(403);
  });

  it('makes the audit and workflow history immutable at database level', async () => {
    await expect(prisma.$executeRaw`UPDATE "ActivityLog" SET "action" = 'tampered'`).rejects.toThrow();
    await expect(prisma.$executeRaw`DELETE FROM "ActivityLog"`).rejects.toThrow();
    await expect(prisma.$executeRaw`UPDATE "HandoverItemEvent" SET "comment" = 'tampered'`).rejects.toThrow();
    await expect(prisma.$executeRaw`DELETE FROM "Comment"`).rejects.toThrow();
  });
});
