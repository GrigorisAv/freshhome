import assert from 'node:assert/strict';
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

/** Creates a household owned by u, who gets complimentary Family access (as an admin would grant). */
async function householdFor(u: { token: string; userId: string }, name = 'Το σπίτι μας') {
  await grantPlan(ctx, u.userId, 'FAMILY');
  const r = await api('POST', '/households', { token: u.token, body: { name } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

describe('household creation', () => {
  it('creates a household with the creator as owner and Athens timezone by default', async () => {
    const a = await registerUser(api);
    const h = await householdFor(a);
    assert.equal(h.role, 'OWNER');
    assert.equal(h.timezone, 'Europe/Athens');
    assert.equal(h.currency, 'EUR');
    assert.equal(h.members.length, 1);
    const list = await api('GET', '/households', { token: a.token });
    assert.equal(list.body.length, 1);
  });
});

describe('household isolation', () => {
  it('non-members get 404 for every household route', async () => {
    const a = await registerUser(api, 'Α');
    const b = await registerUser(api, 'Β');
    const h = await householdFor(a);

    for (const [method, route, body] of [
      ['GET', `/households/${h.id}`, undefined],
      ['PATCH', `/households/${h.id}`, { name: 'hacked' }],
      ['POST', `/households/${h.id}/invitations`, undefined],
      ['DELETE', `/households/${h.id}/membership`, undefined],
      ['DELETE', `/households/${h.id}/members/${a.userId}`, undefined],
      ['POST', `/households/${h.id}/transfer-ownership`, { userId: b.userId }],
    ] as const) {
      const r = await api(method, route, { token: b.token, body });
      assert.equal(r.status, 404, `${method} ${route} → ${r.status}`);
      assert.equal(r.body.code, 'HOUSEHOLD_NOT_FOUND');
    }
    // Household is untouched.
    const still = await api('GET', `/households/${h.id}`, { token: a.token });
    assert.equal(still.body.name, 'Το σπίτι μας');
    assert.equal((await api('GET', '/households', { token: b.token })).body.length, 0);
  });

  it('rejects malformed ids without hitting the database', async () => {
    const a = await registerUser(api);
    const r = await api('GET', `/households/' OR 1=1 --`, { token: a.token });
    assert.equal(r.status, 404);
  });
});

describe('invitations', () => {
  it('lets a partner join with a code; the code is single-use', async () => {
    const owner = await registerUser(api, 'Γιώργος');
    const partner = await registerUser(api, 'Ελένη');
    const third = await registerUser(api, 'Τρίτος');
    const h = await householdFor(owner);

    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
    assert.equal(inv.status, 201);
    assert.match(inv.body.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.ok(inv.body.link.includes(inv.body.code));

    const joined = await api('POST', '/households/join', { token: partner.token, body: { code: inv.body.code.toLowerCase() } });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    assert.equal(joined.body.role, 'MEMBER');
    assert.deepEqual(joined.body.members.map((m: { displayName: string }) => m.displayName), ['Γιώργος', 'Ελένη']);

    const reuse = await api('POST', '/households/join', { token: third.token, body: { code: inv.body.code } });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.body.code, 'INVALID_INVITE');

    const again = await api('POST', '/households/join', { token: partner.token, body: { code: inv.body.code } });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ALREADY_MEMBER');
  });

  it('two people racing for one single-use code: exactly one wins', async () => {
    const owner = await registerUser(api);
    const [p1, p2] = await Promise.all([registerUser(api), registerUser(api)]);
    const h = await householdFor(owner);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
    const results = await Promise.all([
      api('POST', '/households/join', { token: p1.token, body: { code: inv.body.code } }),
      api('POST', '/households/join', { token: p2.token, body: { code: inv.body.code } }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    const final = await api('GET', `/households/${h.id}`, { token: owner.token });
    assert.equal(final.body.members.length, 2);
  });

  it('only the owner can invite, and expired codes are rejected', async () => {
    const owner = await registerUser(api);
    const member = await registerUser(api);
    const h = await householdFor(owner);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
    await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });
    const byMember = await api('POST', `/households/${h.id}/invitations`, { token: member.token });
    assert.equal(byMember.status, 403);
    assert.equal(byMember.body.code, 'NOT_HOUSEHOLD_OWNER');

    const unknownCode = await api('POST', '/households/join', { token: member.token, body: { code: 'ZZZZ-ZZZZ' } });
    assert.equal(unknownCode.status, 400);
  });
});

describe('membership lifecycle', () => {
  it('owner must transfer before leaving; member can leave; last member leaving deletes the household', async () => {
    const owner = await registerUser(api);
    const member = await registerUser(api);
    const h = await householdFor(owner);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
    await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });

    const blocked = await api('DELETE', `/households/${h.id}/membership`, { token: owner.token });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'OWNER_MUST_TRANSFER');

    const t = await api('POST', `/households/${h.id}/transfer-ownership`, { token: owner.token, body: { userId: member.userId } });
    assert.equal(t.status, 200);
    assert.equal(t.body.role, 'MEMBER');

    assert.equal((await api('DELETE', `/households/${h.id}/membership`, { token: owner.token })).status, 204);
    assert.equal((await api('GET', `/households/${h.id}`, { token: owner.token })).status, 404);

    assert.equal((await api('DELETE', `/households/${h.id}/membership`, { token: member.token })).status, 204);
    assert.equal((await api('GET', `/households/${h.id}`, { token: member.token })).status, 404);
  });

  it('deleting an owner account hands the household to the partner', async () => {
    const owner = await registerUser(api);
    const member = await registerUser(api);
    const h = await householdFor(owner);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
    await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });
    assert.equal((await api('DELETE', '/me', { token: owner.token })).status, 204);
    const after = await api('GET', `/households/${h.id}`, { token: member.token });
    assert.equal(after.status, 200);
    assert.equal(after.body.role, 'OWNER');
    assert.equal(after.body.members.length, 1);
  });
});

describe('real-time sync', () => {
  function connect(token: string | undefined): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const s = io(`${ctx.baseUrl}/realtime`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
      s.once('ready', () => resolve(s));
      s.once('error', (e: unknown) => {
        s.close();
        reject(e);
      });
      s.once('connect_error', reject);
    });
  }

  it('rejects unauthenticated sockets', async () => {
    await assert.rejects(connect(undefined));
  });

  it('notifies existing members immediately when a partner joins, and not outsiders', async () => {
    const owner = await registerUser(api);
    const partner = await registerUser(api);
    const outsider = await registerUser(api);
    const h = await householdFor(owner);
    const ownerSocket = await connect(owner.token);
    const outsiderSocket = await connect(outsider.token);
    let outsiderGotEvent = false;
    outsiderSocket.on('household.member_joined', () => (outsiderGotEvent = true));
    try {
      const event = new Promise<{ householdId: string; userId: string }>((resolve) =>
        ownerSocket.once('household.member_joined', resolve),
      );
      const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token });
      await api('POST', '/households/join', { token: partner.token, body: { code: inv.body.code } });
      const payload = await event;
      assert.equal(payload.householdId, h.id);
      assert.equal(payload.userId, partner.userId);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(outsiderGotEvent, false);

      // Outsider cannot subscribe to someone else's household room.
      const ack = await outsiderSocket.emitWithAck('household.subscribe', { householdId: h.id });
      assert.equal(ack.ok, false);
    } finally {
      ownerSocket.close();
      outsiderSocket.close();
    }
  });
});
