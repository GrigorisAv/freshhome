import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { addDays, todayInTimeZone } from '@freshhome/shared';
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

describe('pantry', () => {
  it('adds batches with status from the household date; no date → pending queue; batches are never merged', async () => {
    const f = await family();
    const inv0 = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body;
    assert.ok(inv0.locations.length >= 5, 'default locations exist');

    const soon = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Γιαούρτι', quantity: 2, expiresOn: addDays(today(), 2), expirationType: 'USE_BY' } });
    assert.equal(soon.status, 201, JSON.stringify(soon.body));
    assert.equal(soon.body.batch.status, 'EXPIRING_SOON');
    assert.equal(soon.body.batch.daysLeft, 2);
    const fridge = inv0.locations.find((l: { kind: string }) => l.kind === 'FRIDGE');
    assert.equal(soon.body.batch.storageLocationId, fridge.id, 'dairy defaults to the fridge');

    const later = await api('POST', `/households/${f.householdId}/inventory`, { token: f.member.token, body: { name: 'γιαούρτι', quantity: 1, expiresOn: addDays(today(), 20) } });
    assert.equal(later.body.batch.productId, soon.body.batch.productId, 'same product');
    assert.notEqual(later.body.batch.id, soon.body.batch.id, 'separate batch with its own date');

    const noDate = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Τυρί φέτα' } });
    assert.equal(noDate.body.batch.expirationPending, true);
    assert.equal(noDate.body.batch.expiresOn, null, 'never guessed');
    const salt = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Αλάτι', noExpiration: true } });
    assert.equal(salt.body.batch.expirationPending, false);

    const expired = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Γάλα', expiresOn: addDays(today(), -1) } });
    assert.equal(expired.body.batch.status, 'EXPIRED');

    const inv = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.member.token })).body;
    assert.equal(inv.counts.active, 5);
    assert.equal(inv.counts.expired, 1);
    assert.equal(inv.counts.expiringSoon, 1);
    assert.equal(inv.counts.pendingDates, 1);
    assert.equal(inv.batches[0].name, 'Γάλα', 'soonest expiry first');

    // Setting the date clears the pending flag.
    const dated = await api('PATCH', `/inventory/${noDate.body.batch.id}`, { token: f.owner.token, body: { expiresOn: addDays(today(), 10), expirationType: 'BEST_BEFORE' } });
    assert.equal(dated.status, 200, JSON.stringify(dated.body));
    assert.equal(dated.body.batch.expirationPending, false);
    assert.equal(dated.body.batch.expirationType, 'BEST_BEFORE');
  });

  it('rejects invalid dates and other households’ locations', async () => {
    const f = await family();
    const bad = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Χ', expiresOn: '2026-02-30' } });
    assert.equal(bad.status, 400);
    const other = await family();
    const otherLoc = (await api('GET', `/households/${other.householdId}/inventory`, { token: other.owner.token })).body.locations[0].id;
    const r = await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Χ', storageLocationId: otherLoc } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'INVALID_LOCATION');
  });

  it('consume partially, consume all, undo; operation ids make retries safe', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Αυγά', quantity: 6, expiresOn: addDays(today(), 9) } })).body.batch;
    const op = randomUUID();
    const c1 = await api('POST', `/inventory/${b.id}/consume`, { token: f.member.token, body: { quantity: 2, operationId: op } });
    assert.equal(c1.status, 200, JSON.stringify(c1.body));
    assert.equal(c1.body.batch.quantity, 4);
    const replay = await api('POST', `/inventory/${b.id}/consume`, { token: f.member.token, body: { quantity: 2, operationId: op } });
    assert.equal(replay.body.batch.quantity, 4, 'replayed op did not consume again');
    assert.equal(replay.body.transactionId, c1.body.transactionId);

    const all = await api('POST', `/inventory/${b.id}/consume`, { token: f.owner.token, body: {} });
    assert.equal(all.body.batch.quantity, 0);
    assert.equal(all.body.batch.status, 'CONSUMED');
    let inv = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body;
    assert.equal(inv.batches.length, 0, 'finished batch leaves the pantry');

    // Only the latest change can be undone.
    const stale = await api('POST', `/inventory-transactions/${c1.body.transactionId}/undo`, { token: f.owner.token });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'UNDO_STALE');
    const undo = await api('POST', `/inventory-transactions/${all.body.transactionId}/undo`, { token: f.owner.token });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    assert.equal(undo.body.batch.quantity, 4);
    assert.equal(undo.body.batch.status, 'AVAILABLE');
    const again = await api('POST', `/inventory-transactions/${all.body.transactionId}/undo`, { token: f.owner.token });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ALREADY_UNDONE');
    inv = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body;
    assert.equal(inv.batches.length, 1);

    // The audit trail adds up to the batch quantity.
    const sum = await ctx.prisma.inventoryTransaction.aggregate({ where: { batchId: b.id }, _sum: { quantityDelta: true } });
    assert.equal(Number(sum._sum.quantityDelta), 4);
    assert.equal(await ctx.prisma.consumptionEvent.count({ where: { batchId: b.id } }), 1, 'undone consumption removed from stats');
  });

  it('discarding records waste with an estimate from the price actually paid', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Μαρούλι', quantity: 2, priceCents: 300 } })).body.batch;
    const d = await api('POST', `/inventory/${b.id}/discard`, { token: f.owner.token, body: { reason: 'SPOILED', quantity: 1 } });
    assert.equal(d.status, 200);
    assert.equal(d.body.batch.quantity, 1);
    const waste = await ctx.prisma.wasteEvent.findFirstOrThrow({ where: { batchId: b.id } });
    assert.equal(waste.estimatedCostCents, 150);
    assert.equal(waste.reason, 'SPOILED');
    const unpriced = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Ντομάτες' } })).body.batch;
    await api('POST', `/inventory/${unpriced.id}/discard`, { token: f.owner.token, body: { reason: 'EXPIRED' } });
    const w2 = await ctx.prisma.wasteEvent.findFirstOrThrow({ where: { batchId: unpriced.id } });
    assert.equal(w2.estimatedCostCents, null, 'no invented cost');
  });

  it('version conflicts are reported with the current batch', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Βούτυρο', quantity: 1 } })).body.batch;
    await api('PATCH', `/inventory/${b.id}`, { token: f.member.token, body: { quantity: 2, expectedVersion: b.version } });
    const stale = await api('PATCH', `/inventory/${b.id}`, { token: f.owner.token, body: { quantity: 3, expectedVersion: b.version } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'VERSION_CONFLICT');
    assert.equal(stale.body.current.quantity, 2);
  });

  it('read-only members can view but not change; outsiders get 404', async () => {
    const f = await family('READ_ONLY');
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Μέλι' } })).body.batch;
    assert.equal((await api('GET', `/households/${f.householdId}/inventory`, { token: f.member.token })).status, 200);
    const w = await api('POST', `/inventory/${b.id}/consume`, { token: f.member.token, body: {} });
    assert.equal(w.status, 403);
    const outsider = await registerUser(api, 'Ξένος');
    await grantPlan(ctx, outsider.userId, 'PERSONAL');
    assert.equal((await api('POST', `/inventory/${b.id}/consume`, { token: outsider.token, body: {} })).status, 404);
    assert.equal((await api('GET', `/households/${f.householdId}/inventory`, { token: outsider.token })).status, 404);
  });

  it('low stock is reported from the minimum the household set — the list is never changed automatically', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Καφές', quantity: 1, minimumQuantity: 2 } })).body.batch;
    const inv = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body;
    assert.equal(inv.lowStock.length, 1);
    assert.equal(inv.lowStock[0].name, 'Καφές');
    const list = (await api('GET', `/lists/${f.listId}`, { token: f.owner.token })).body;
    assert.equal(list.items.length, 0, 'nothing was added to the list by itself');
    const r = await api('PUT', `/products/${b.productId}/minimum`, { token: f.owner.token, body: { minimumQuantity: null } });
    assert.equal(r.status, 200);
    assert.equal((await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body.lowStock.length, 0);
  });
});

describe('checkout (Τέλος αγορών)', () => {
  it('moves bought items to the pantry once; unbought items stay; retries change nothing', async () => {
    const f = await family();
    const add = (name: string, extra = {}) => api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name, ...extra } });
    const milk = (await add('Γάλα', { quantity: 2 })).body.item;
    const bread = (await add('Ψωμί')).body.item;
    const soap = (await add('Σαπούνι')).body.item;
    const later = (await add('Καφές')).body.item;
    await api('PATCH', `/list-items/${milk.id}`, { token: f.member.token, body: { state: 'PURCHASED', actualPriceCents: 150 } });
    await api('PATCH', `/list-items/${bread.id}`, { token: f.member.token, body: { state: 'PURCHASED' } });
    await api('PATCH', `/list-items/${soap.id}`, { token: f.member.token, body: { state: 'PURCHASED' } });

    const key = randomUUID();
    const body = { checkoutKey: key, items: [{ listItemId: milk.id, expiresOn: addDays(today(), 5), expirationType: 'USE_BY' }, { listItemId: soap.id, addToInventory: false }] };
    const r = await api('POST', `/lists/${f.listId}/checkout`, { token: f.member.token, body });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(
      [r.body.created, r.body.itemsPurchased, r.body.batchesCreated, r.body.pendingDates, r.body.totalCents],
      [true, 3, 2, 1, 300],
    );

    const retry = await api('POST', `/lists/${f.listId}/checkout`, { token: f.member.token, body });
    assert.equal(retry.body.created, false);
    assert.equal(retry.body.sessionId, r.body.sessionId);

    const inv = (await api('GET', `/households/${f.householdId}/inventory`, { token: f.owner.token })).body;
    assert.equal(inv.batches.length, 2, 'retry created no extra batches');
    const milkBatch = inv.batches.find((b: { name: string }) => b.name === 'Γάλα');
    assert.equal(milkBatch.quantity, 2);
    assert.equal(milkBatch.priceCents, 300);
    assert.equal(milkBatch.expirationPending, false);
    const breadBatch = inv.batches.find((b: { name: string }) => b.name === 'Ψωμί');
    assert.equal(breadBatch.expirationPending, true, 'no date at the store → pending queue');

    const list = (await api('GET', `/lists/${f.listId}`, { token: f.owner.token })).body;
    assert.deepEqual(list.items.map((i: { id: string }) => i.id), [later.id], 'only the unbought item remains');

    const again = await api('POST', `/lists/${f.listId}/checkout`, { token: f.member.token, body: { checkoutKey: randomUUID(), items: [] } });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NOTHING_PURCHASED');
  });

  it('two members finishing at the same time add each item only once', async () => {
    const f = await family();
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Ρύζι' } })).body.item;
    await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { state: 'PURCHASED' } });
    const [a, b] = await Promise.all([
      api('POST', `/lists/${f.listId}/checkout`, { token: f.owner.token, body: { checkoutKey: randomUUID() } }),
      api('POST', `/lists/${f.listId}/checkout`, { token: f.member.token, body: { checkoutKey: randomUUID() } }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409], `${JSON.stringify(a.body)} ${JSON.stringify(b.body)}`);
    assert.equal(await ctx.prisma.inventoryBatch.count({ where: { householdId: f.householdId } }), 1);
  });

  it('adding something already in the pantry returns a hint but still adds it', async () => {
    const f = await family();
    await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Γάλα', quantity: 1, expiresOn: addDays(today(), 3) } });
    await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Ντομάτες', expiresOn: addDays(today(), -2) } });
    const a = await api('POST', `/lists/${f.listId}/items`, { token: f.member.token, body: { name: 'γάλα' } });
    assert.equal(a.status, 201);
    assert.equal(a.body.alreadyHave.quantity, 1);
    assert.equal(a.body.alreadyHave.nearestExpiry, addDays(today(), 3));
    const t = await api('POST', `/lists/${f.listId}/items`, { token: f.member.token, body: { name: 'Ντομάτες' } });
    assert.equal(t.body.alreadyHave, null, 'expired stock does not count as at home');
    const list = (await api('GET', `/lists/${f.listId}`, { token: f.owner.token })).body;
    assert.equal(list.items.length, 2);
  });
});
