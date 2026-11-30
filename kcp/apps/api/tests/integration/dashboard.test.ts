import { beforeAll, describe, expect, it } from 'vitest';
import { HAS_DB, buildTestApp, createWorld, globalTemplateId, inDays, resetDb, type Client } from '../helpers.js';

const { app } = buildTestApp();

describe.skipIf(!HAS_DB)('dashboards, progress and deadline notifications are computed from real records', () => {
  let orgId: string;
  let admin: Client, trans: Client, succ: Client, collab: Client;
  let h1: string, h2: string;
  const a = () => `/orgs/${orgId}`;

  beforeAll(async () => {
    await resetDb();
    const w = await createWorld(app, 'COMPANY', { admin: ['ORG_ADMIN'], trans: ['TRANSMITTER'], succ: ['SUCCESSOR'], collab: ['COLLABORATOR'] });
    orgId = w.orgId;
    ({ admin, trans, succ, collab } = w.clients as Record<'admin' | 'trans' | 'succ' | 'collab', Client>);
    const tpl = await globalTemplateId(admin, orgId);
    const make = async (title: string) =>
      (await admin.post(`${a()}/handovers`, {
        title, reason: 'ROLE_CHANGE', deadline: inDays(7), templateId: tpl,
        transmitterIds: [trans.userId], successorIds: [succ.userId], supervisorIds: [admin.userId],
      })).body.id as string;
    h1 = await make('Transmission 1');
    h2 = await make('Transmission 2');
    for (const id of [h1, h2]) await admin.post(`${a()}/handovers/${id}/start`);

    const items1 = (await admin.get(`${a()}/handovers/${h1}/items`)).body.items;
    const items2 = (await admin.get(`${a()}/handovers/${h2}/items`)).body.items;
    // two items of h2 become overdue (still "to transmit")
    for (const item of [items2[5], items2[6]]) await admin.patch(`${a()}/items/${item.id}`, { dueDate: inDays(-3) });
    // h1: two items submitted, one of them validated
    for (const item of [items1[0], items1[1]]) {
      await trans.patch(`${a()}/items/${item.id}`, { content: 'Contenu' });
      await trans.post(`${a()}/items/${item.id}/transition`, { to: 'SUBMITTED' });
    }
    await succ.post(`${a()}/items/${items1[0].id}/transition`, { to: 'VALIDATED' });
    const cat = (await admin.get(`${a()}/categories`)).body.items[0].id;
    await admin.post(`${a()}/knowledge`, { title: 'Une fiche', description: '', categoryId: cat });
  });

  it('computes organization counters for a manager', async () => {
    const d = (await admin.get(`${a()}/dashboard`)).body;
    expect(d.counters).toMatchObject({
      activeHandovers: 2, draftHandovers: 0, pendingReviewHandovers: 0, completedHandovers: 0,
      itemsAwaitingReview: 1, overdueItems: 2, knowledgeEntries: 1,
    });
    expect(d.itemsByStatus).toEqual({ TO_TRANSMIT: 12, SUBMITTED: 1, VALIDATED: 1 });
    expect(d.overdueItems).toHaveLength(2);
    expect(d.upcomingDeadlines.handovers).toHaveLength(2);
    expect(d.recentActivity.length).toBeGreaterThan(0);
  });

  it('scopes the dashboard to what the user may see', async () => {
    const own = (await trans.get(`${a()}/dashboard`)).body.counters;
    expect(own.activeHandovers).toBe(2);
    const outsider = (await collab.get(`${a()}/dashboard`)).body;
    expect(outsider.counters).toMatchObject({ activeHandovers: 0, itemsAwaitingReview: 0, overdueItems: 0 });
    expect(outsider.recentActivity.every((e: { actor: { id: string } | null }) => e.actor?.id === collab.userId)).toBe(true);
  });

  it('reports handover progress from stored item statuses', async () => {
    const list = (await admin.get(`${a()}/handovers?pageSize=50`)).body.items;
    const p1 = list.find((h: { id: string }) => h.id === h1).progress;
    const p2 = list.find((h: { id: string }) => h.id === h2).progress;
    expect(p1).toMatchObject({ total: 7, validated: 1, submitted: 1, toTransmit: 5, percent: 14 });
    expect(p2).toMatchObject({ total: 7, validated: 0, percent: 0 });
    const outsiderList = (await collab.get(`${a()}/handovers`)).body;
    expect(outsiderList.total).toBe(0);
  });

  it('filters handovers and items', async () => {
    expect((await admin.get(`${a()}/handovers?status=DRAFT`)).body.total).toBe(0);
    expect((await admin.get(`${a()}/handovers?status=IN_PROGRESS&priority=MEDIUM`)).body.total).toBe(2);
    expect((await admin.get(`${a()}/handovers?q=Transmission 2`)).body.total).toBe(1);
    expect((await admin.get(`${a()}/handovers?participantId=${collab.userId}`)).body.total).toBe(0);
    expect((await admin.get(`${a()}/items?status=SUBMITTED`)).body.total).toBe(1);
    expect((await admin.get(`${a()}/items?overdue=true`)).body.total).toBe(2);
    expect((await admin.get(`${a()}/items?assigneeId=${trans.userId}&handoverId=${h1}`)).body.total).toBe(7);
  });

  it('builds the personal task list and next actions', async () => {
    const mine = (await trans.get('/me/tasks')).body;
    expect(mine.toTransmit).toHaveLength(12);
    expect(mine.toReview).toHaveLength(0);
    expect(mine.nextActions.length).toBeGreaterThan(0);
    expect(mine.nextActions.length).toBeLessThanOrEqual(5);
    const review = (await succ.get('/me/tasks')).body;
    expect(review.toReview).toHaveLength(1);
    expect(review.toTransmit).toHaveLength(0);
    expect((await collab.get('/me/tasks')).body.toTransmit).toHaveLength(0);
  });

  it('creates de-duplicated deadline notifications for overdue assigned items', async () => {
    const count = async () =>
      (await trans.get('/notifications?pageSize=100')).body.items.filter((n: { type: string }) => n.type === 'DEADLINE_APPROACHING').length;
    const first = await count();
    expect(first).toBe(2);
    expect(await count()).toBe(first);
  });

  it('builds a provisional report from stored records', async () => {
    const r = (await admin.get(`${a()}/handovers/${h1}/report`)).body;
    expect(r.isFinal).toBe(false);
    expect(r.totals).toMatchObject({ items: 7, validatedItems: 1, incompleteItems: 6, percent: 14, clarificationRequests: 0 });
    expect(r.incompleteItems).toHaveLength(6);
    expect(r.timeline).toHaveLength(3);
  });
});
