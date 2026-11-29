import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { addDays, periodRange, todayInTimeZone } from '@freshhome/shared';
import { client, grantPlan, registerUser, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;

before(async () => {
  ctx = await startTestApp();
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

const today = () => todayInTimeZone('Europe/Athens');

async function family(memberRole: 'MEMBER' | 'READ_ONLY' = 'MEMBER') {
  const owner = await registerUser(api, 'Μαρία');
  await grantPlan(ctx, owner.userId, 'FAMILY');
  const h = (await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } })).body;
  const member = await registerUser(api, 'Γιώργος');
  const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: { role: memberRole } });
  await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });
  const lists = (await api('GET', `/households/${h.id}/lists`, { token: owner.token })).body;
  return { owner, member, householdId: h.id as string, listId: lists[0].id as string };
}

/** Adds items to the list, marks them bought with prices, and checks out. */
async function shop(f: Awaited<ReturnType<typeof family>>, items: Array<{ name: string; price?: number; quantity?: number }>) {
  for (const it of items) {
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: it.name, quantity: it.quantity ?? 1 } })).body.item;
    await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { state: 'PURCHASED', ...(it.price != null ? { actualPriceCents: it.price } : {}) } });
  }
  const r = await api('POST', `/lists/${f.listId}/checkout`, { token: f.owner.token, body: { checkoutKey: randomUUID() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

describe('spending', () => {
  it('sums recorded purchases, breaks down by category from item prices, and never counts unknown totals', async () => {
    const f = await family();
    await shop(f, [{ name: 'Γάλα', price: 150, quantity: 2 }, { name: 'Ψωμί', price: 120 }, { name: 'Σαπούνι' }]);
    await shop(f, [{ name: 'Ντομάτες' }]); // no prices at all → unknown total
    const manual = await api('POST', `/households/${f.householdId}/purchases`, { token: f.member.token, body: { totalCents: 850, storeName: 'Φούρνος' } });
    assert.equal(manual.status, 201, JSON.stringify(manual.body));

    const s = (await api('GET', `/households/${f.householdId}/spending?period=MONTH`, { token: f.member.token })).body;
    assert.equal(s.spentCents, 300 + 120 + 850);
    assert.equal(s.purchasesCount, 3);
    assert.equal(s.unpricedPurchases, 1);
    const dairy = s.byCategory.find((c: { categoryCode: string }) => c.categoryCode === 'DAIRY');
    assert.equal(dairy.cents, 300);
    assert.equal(s.unallocatedCents, 850, 'the bakery receipt has no item breakdown');
    assert.deepEqual(s.byStore[0], { name: 'Φούρνος', cents: 850, count: 1 });
    assert.equal(s.trend.length, 6);
    assert.equal(s.trend[5].cents, s.spentCents);
    assert.equal(s.budget, null);
    assert.equal(s.usedPercent, null);
    const range = periodRange(today(), 'MONTH');
    assert.equal(s.start, range.start);
    const listTrip = s.purchases.find((p: { listName: string | null; pricedItems: number }) => p.listName && p.pricedItems === 2);
    assert.equal(listTrip.itemsCount, 3);
    assert.equal(listTrip.manual, false);
    assert.equal(listTrip.completedBy.displayName, 'Μαρία');
  });

  it('a typed receipt total replaces the item sum and can be reverted', async () => {
    const f = await family();
    await shop(f, [{ name: 'Γάλα', price: 150 }, { name: 'Τυρί' }]);
    let s = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    const p = s.purchases[0];
    assert.equal(p.totalCents, 150);
    const upd = await api('PATCH', `/purchases/${p.id}`, { token: f.owner.token, body: { totalCents: 1234, storeName: 'Σκλαβενίτης' } });
    assert.equal(upd.status, 200, JSON.stringify(upd.body));
    s = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.equal(s.spentCents, 1234);
    assert.equal(s.purchases[0].totalEnteredManually, true);
    assert.equal(s.purchases[0].storeName, 'Σκλαβενίτης');
    assert.equal(s.byCategory.length, 0, 'no misleading breakdown once the total is typed');
    assert.equal(s.unallocatedCents, 1234);
    await api('PATCH', `/purchases/${p.id}`, { token: f.owner.token, body: { totalCents: null } });
    s = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.equal(s.spentCents, 150);
    // Trip history linked to the pantry cannot be deleted; hand-entered purchases can.
    assert.equal((await api('DELETE', `/purchases/${p.id}`, { token: f.owner.token })).status, 409);
  });

  it('purchases are placed on their local date; future dates are rejected; previous periods are reachable', async () => {
    const f = await family();
    const lastMonth = periodRange(today(), 'MONTH', -1);
    const r = await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 4000, date: lastMonth.end } });
    assert.equal(r.status, 201);
    const fut = await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 100, date: addDays(today(), 1) } });
    assert.equal(fut.status, 400);
    assert.equal(fut.body.code, 'DATE_IN_FUTURE');
    const now = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.equal(now.spentCents, 0);
    assert.equal(now.previousSpentCents, 4000);
    const prev = (await api('GET', `/households/${f.householdId}/spending?offset=-1`, { token: f.owner.token })).body;
    assert.equal(prev.spentCents, 4000);
    assert.equal(prev.isCurrent, false);
    assert.equal(prev.projectedCents, null);
    assert.equal(prev.purchases[0].date, lastMonth.end);
    // Idempotent by client id; deletable because it was entered by hand.
    const id = randomUUID();
    await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { id, totalCents: 500 } });
    const again = await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { id, totalCents: 500 } });
    assert.equal(again.body.created, false);
    assert.equal((await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body.spentCents, 500);
    assert.equal((await api('DELETE', `/purchases/${id}`, { token: f.member.token })).status, 200);
  });

  it('budget: remaining and percentage; every member is notified once at 80% and once at 100%', async () => {
    const f = await family();
    const set = await api('PUT', `/households/${f.householdId}/budget`, { token: f.member.token, body: { period: 'MONTH', amountCents: 10000 } });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 5000 } });
    let s = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.deepEqual([s.remainingCents, s.usedPercent], [5000, 50]);
    const count = (kind: string) => ctx.prisma.notification.count({ where: { householdId: f.householdId, kind } });
    assert.equal(await count('BUDGET_80'), 0);

    await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 3500 } });
    assert.equal(await count('BUDGET_80'), 2, 'both members');
    await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 100 } });
    assert.equal(await count('BUDGET_80'), 2, 'not repeated');
    await api('POST', `/households/${f.householdId}/purchases`, { token: f.owner.token, body: { totalCents: 2000 } });
    assert.equal(await count('BUDGET_100'), 2);
    const n = (await api('GET', '/me/notifications', { token: f.member.token })).body;
    assert.ok(JSON.stringify(n).includes('budget'), 'visible in the member’s notifications');
    s = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.equal(s.remainingCents, -600);

    // A weekly budget replaces the monthly one; asking for months shows no percentage.
    await api('PUT', `/households/${f.householdId}/budget`, { token: f.owner.token, body: { period: 'WEEK', amountCents: 3000 } });
    s = (await api('GET', `/households/${f.householdId}/spending?period=MONTH`, { token: f.owner.token })).body;
    assert.equal(s.budget.period, 'WEEK');
    assert.equal(s.usedPercent, null);
    await api('PUT', `/households/${f.householdId}/budget`, { token: f.owner.token, body: { period: 'WEEK', amountCents: null } });
    assert.equal((await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body.budget, null);
  });

  it('waste estimates appear in the period; read-only members can view but not change; outsiders get 404', async () => {
    const f = await family('READ_ONLY');
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Μαρούλι', priceCents: 200 } })).body.batch;
    await api('POST', `/inventory/${b.id}/discard`, { token: f.owner.token, body: { reason: 'SPOILED' } });
    const s = await api('GET', `/households/${f.householdId}/spending`, { token: f.member.token });
    assert.equal(s.status, 200);
    assert.deepEqual(s.body.waste, { estimatedCents: 200, events: 1, unpricedEvents: 0 });
    assert.equal((await api('PUT', `/households/${f.householdId}/budget`, { token: f.member.token, body: { period: 'MONTH', amountCents: 5000 } })).status, 403);
    assert.equal((await api('POST', `/households/${f.householdId}/purchases`, { token: f.member.token, body: { totalCents: 5 } })).status, 403);
    const outsider = await registerUser(api, 'Ξένος');
    await grantPlan(ctx, outsider.userId, 'PERSONAL');
    assert.equal((await api('GET', `/households/${f.householdId}/spending`, { token: outsider.token })).status, 404);
    const p = (await api('GET', `/households/${f.householdId}/spending`, { token: f.owner.token })).body;
    assert.equal(p.purchases.length, 0);
  });
});
