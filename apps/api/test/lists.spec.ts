import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { io, type Socket } from 'socket.io-client';
import { client, grantPlan, registerUser, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;

before(async () => {
  ctx = await startTestApp();
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

/** Owner with Family access + a household + one invited member (role configurable). */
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

function connect(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(`${ctx.baseUrl}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.once('ready', () => resolve(s));
    s.once('connect_error', reject);
  });
}

describe('shared shopping lists', () => {
  it('every household starts with a default list', async () => {
    const f = await family();
    const lists = await api('GET', `/households/${f.householdId}/lists`, { token: f.member.token });
    assert.equal(lists.status, 200);
    assert.equal(lists.body.length, 1);
    assert.equal(lists.body[0].isDefault, true);
  });

  it('adding auto-categorizes, attributes the author and notifies the other member in real time', async () => {
    const f = await family();
    const sock = await connect(f.member.token);
    try {
      const event = new Promise<{ action: string; actor: { displayName: string }; itemName: string }>((r) => sock.once('list.changed', r));
      const add = await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Γάλα φρέσκο' } });
      assert.equal(add.status, 201, JSON.stringify(add.body));
      assert.equal(add.body.item.categoryCode, 'DAIRY');
      assert.equal(add.body.item.addedBy.displayName, 'Μαρία');
      const e = await event;
      assert.deepEqual([e.action, e.actor.displayName, e.itemName], ['ITEM_ADDED', 'Μαρία', 'Γάλα φρέσκο']);
      // The member sees it immediately.
      const seen = await api('GET', `/lists/${f.listId}`, { token: f.member.token });
      assert.equal(seen.body.items[0].name, 'Γάλα φρέσκο');
    } finally {
      sock.close();
    }
  });

  it('merges a duplicate pending item instead of adding a second row, and retries are idempotent', async () => {
    const f = await family();
    const id = randomUUID();
    const a = await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { id, name: 'Αυγά', quantity: 6 } });
    const retry = await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { id, name: 'Αυγά', quantity: 6 } });
    assert.equal(retry.body.item.id, a.body.item.id);
    assert.equal(retry.body.item.quantity, 6, 'retry did not add again');
    const dup = await api('POST', `/lists/${f.listId}/items`, { token: f.member.token, body: { name: 'αυγά', quantity: 4 } });
    assert.equal(dup.body.merged, true);
    assert.equal(dup.body.item.quantity, 10);
    const list = await api('GET', `/lists/${f.listId}`, { token: f.owner.token });
    assert.equal(list.body.items.length, 1);
  });

  it('marking purchased records who bought it; undo restores it', async () => {
    const f = await family();
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Ψωμί' } })).body.item;
    const bought = await api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { state: 'PURCHASED', actualPriceCents: 120 } });
    assert.equal(bought.body.state, 'PURCHASED');
    assert.equal(bought.body.purchasedBy.displayName, 'Γιώργος');
    const ownerView = await api('GET', `/lists/${f.listId}`, { token: f.owner.token });
    assert.deepEqual([ownerView.body.pending, ownerView.body.purchased, ownerView.body.estimatedTotalCents], [0, 1, 120]);
    const undo = await api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { state: 'PENDING' } });
    assert.equal(undo.body.purchasedBy, null);
  });

  it('never silently overwrites: stale versions and concurrent edits get 409 with the current item', async () => {
    const f = await family();
    const item = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Τυρί' } })).body.item;
    const ok = await api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { quantity: 2, expectedVersion: item.version } });
    assert.equal(ok.status, 200);
    const stale = await api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { quantity: 5, expectedVersion: item.version } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'VERSION_CONFLICT');
    assert.equal(stale.body.current.quantity, 2);

    const v = ok.body.version;
    const race = await Promise.all([
      api('PATCH', `/list-items/${item.id}`, { token: f.owner.token, body: { quantity: 3, expectedVersion: v } }),
      api('PATCH', `/list-items/${item.id}`, { token: f.member.token, body: { quantity: 4, expectedVersion: v } }),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  });

  it('read-only members can view but not change; outsiders get 404; no plan means no access', async () => {
    const f = await family('READ_ONLY');
    assert.equal((await api('GET', `/lists/${f.listId}`, { token: f.member.token })).status, 200);
    const denied = await api('POST', `/lists/${f.listId}/items`, { token: f.member.token, body: { name: 'Μήλα' } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'READ_ONLY_MEMBER');

    const outsider = await registerUser(api);
    const r = await api('GET', `/lists/${f.listId}`, { token: outsider.token });
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'LIST_NOT_FOUND');
    assert.equal((await api('PATCH', `/list-items/${randomUUID()}`, { token: outsider.token, body: { quantity: 1 } })).status, 404);

    const noPlan = await registerUser(api);
    const h = (await api('POST', '/households', { token: noPlan.token, body: { name: 'Χωρίς πρόγραμμα' } })).body;
    const blocked = await api('GET', `/households/${h.id}/lists`, { token: noPlan.token });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.code, 'SUBSCRIPTION_REQUIRED');
  });

  it('remembers the last price paid and suggests frequent items from history', async () => {
    const f = await family();
    const milk = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Γάλα' } })).body.item;
    assert.equal(milk.estimatedPriceCents, null, 'never invents a price');
    await api('PATCH', `/list-items/${milk.id}`, { token: f.owner.token, body: { state: 'PURCHASED', actualPriceCents: 159 } });
    const cleared = await api('POST', `/lists/${f.listId}/clear-purchased`, { token: f.owner.token });
    assert.equal(cleared.body.cleared, 1);
    const again = (await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'γάλα' } })).body.item;
    assert.equal(again.estimatedPriceCents, 159);

    const sug = await api('GET', `/households/${f.householdId}/item-suggestions?q=γάλ`, { token: f.member.token });
    assert.equal(sug.status, 200);
    assert.equal(sug.body[0].timesAdded, 2);
    assert.equal(sug.body[0].lastPriceCents, 159);
    assert.equal(sug.body[0].categoryCode, 'DAIRY');
  });

  it('creates extra lists and duplicates a previous list as pending items', async () => {
    const f = await family();
    await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Ντομάτες', estimatedPriceCents: 250 } });
    await api('POST', `/lists/${f.listId}/items`, { token: f.owner.token, body: { name: 'Μακαρόνια' } });
    const copy = await api('POST', `/lists/${f.listId}/duplicate`, { token: f.member.token, body: { name: 'Σαββατοκύριακο' } });
    assert.equal(copy.status, 201);
    assert.deepEqual([copy.body.pending, copy.body.estimatedTotalCents, copy.body.unpricedItems], [2, 250, 1]);
    const lists = await api('GET', `/households/${f.householdId}/lists`, { token: f.owner.token });
    assert.equal(lists.body.length, 2);
    const archiveDefault = await api('PATCH', `/lists/${f.listId}`, { token: f.owner.token, body: { archived: true } });
    assert.equal(archiveDefault.body.code, 'DEFAULT_LIST');
  });
});
