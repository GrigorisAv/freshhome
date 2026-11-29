import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { rebasePatch } from '@freshhome/shared';
import { client, grantPlan, registerUser, startTestApp, type TestContext } from './helpers.js';

/**
 * The offline outbox re-sends changes whose first attempt may or may not have reached
 * the server. These tests pin the server guarantees it relies on.
 */
let ctx: TestContext;
let api: ReturnType<typeof client>;

before(async () => {
  ctx = await startTestApp();
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

async function family() {
  const owner = await registerUser(api, 'Μαρία');
  await grantPlan(ctx, owner.userId, 'FAMILY');
  const h = (await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } })).body;
  const member = await registerUser(api, 'Γιώργος');
  const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
  await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });
  const lists = (await api('GET', `/households/${h.id}/lists`, { token: owner.token })).body;
  return { owner, member, householdId: h.id as string, listId: lists[0].id as string };
}

describe('offline replay guarantees', () => {
  it('a re-sent discard (same operation id) is recorded once', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Μαρούλι', quantity: 2 } })).body.batch;
    const operationId = randomUUID();
    const first = await api('POST', `/inventory/${b.id}/discard`, { token: f.owner.token, body: { reason: 'SPOILED', quantity: 1, operationId } });
    const again = await api('POST', `/inventory/${b.id}/discard`, { token: f.owner.token, body: { reason: 'SPOILED', quantity: 1, operationId } });
    assert.equal(again.status, 200);
    assert.equal(again.body.transactionId, first.body.transactionId);
    assert.equal(again.body.batch.quantity, 1);
    assert.equal(await ctx.prisma.wasteEvent.count({ where: { batchId: b.id } }), 1);
  });

  it('"I used one" made offline still applies after someone else changed the batch', async () => {
    const f = await family();
    const b = (await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Αυγά', quantity: 6 } })).body.batch;
    await api('PATCH', `/inventory/${b.id}`, { token: f.member.token, body: { storageLocationId: null } }); // version moves on
    const r = await api('POST', `/inventory/${b.id}/consume`, { token: f.owner.token, body: { quantity: 1, operationId: randomUUID() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.batch.quantity, 5);
  });

  it('an offline list edit is rebased onto a concurrent change instead of overwriting it', async () => {
    const f = await family();
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Γάλα' } })).body.item;
    // Offline, Μαρία marks it bought. Meanwhile Γιώργος (online) changes the quantity.
    await api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { quantity: 2, expectedVersion: item.version } });
    const stale = await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { state: 'PURCHASED', expectedVersion: item.version } });
    assert.equal(stale.status, 409);
    const current = stale.body.current;
    assert.equal(current.quantity, 2, 'the conflict carries the server’s current item');
    // The client keeps only the fields nobody else touched, then re-sends on the new version.
    const r = rebasePatch({ state: 'PURCHASED' }, { state: item.state }, current);
    assert.deepEqual(r, { patch: { state: 'PURCHASED' }, conflicts: [] });
    const ok = await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { ...r.patch, expectedVersion: current.version } });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.body.state, ok.body.quantity], ['PURCHASED', 2], 'both changes kept');
  });

  it('a removed item is reported as a conflict, not resurrected by an offline edit', async () => {
    const f = await family();
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Ψωμί' } })).body.item;
    await api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { state: 'REMOVED', expectedVersion: item.version } });
    const stale = await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { state: 'PURCHASED', expectedVersion: item.version } });
    assert.equal(stale.status, 409);
    const r = rebasePatch({ state: 'PURCHASED' }, { state: 'PENDING' }, stale.body.current);
    assert.deepEqual(r.conflicts, ['state']);
  });
});
