import { describe, expect, it } from 'vitest';
import { Outbox, type OutboxOp, rebasePatch, type SendOutcome } from './outbox.js';

/** Outbox ops are plain JSON (that is how they are stored). */
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** In-memory storage + a scriptable network. */
function harness(initial: OutboxOp[] = []) {
  let stored: OutboxOp[] = clone(initial);
  let online = true;
  const sent: string[] = [];
  const settled: Array<{ id: string; status: string; late: boolean }> = [];
  const serverSeen = new Set<string>();
  const rules: Record<string, (op: OutboxOp) => SendOutcome> = {};
  const box = new Outbox({
    load: async () => clone(stored),
    save: async (ops) => void (stored = clone(ops)),
    send: async (op) => {
      if (!online) throw new Error('offline');
      sent.push(op.id);
      const rule = rules[op.id];
      if (rule) return rule(op);
      // Idempotent server: a repeated id is acknowledged without applying twice.
      const already = serverSeen.has(op.id);
      serverSeen.add(op.id);
      return { status: 'done', result: { applied: !already } };
    },
    onSettled: (op, outcome, late) => settled.push({ id: op.id, status: outcome.status, late }),
    maxAttempts: 3,
  });
  return {
    box,
    stored: () => stored,
    sent,
    settled,
    rules,
    serverSeen,
    goOffline: () => void (online = false),
    goOnline: () => void (online = true),
  };
}

describe('Outbox', () => {
  it('sends immediately when online', async () => {
    const h = harness();
    expect(await h.box.enqueue('list.add', { name: 'Γάλα' }, 'a')).toEqual({ state: 'sent', result: { applied: true } });
    expect(h.stored()).toEqual([]);
  });

  it('keeps changes on the device while offline and sends them in order later', async () => {
    const h = harness();
    h.goOffline();
    expect(await h.box.enqueue('k', 1, 'a')).toEqual({ state: 'queued' });
    expect(await h.box.enqueue('k', 2, 'b')).toEqual({ state: 'queued' });
    expect(h.stored().map((o) => o.id)).toEqual(['a', 'b']);
    h.goOnline();
    await h.box.flush();
    expect(h.sent).toEqual(['a', 'b']);
    expect(h.settled).toEqual([
      { id: 'a', status: 'done', late: true },
      { id: 'b', status: 'done', late: true },
    ]);
    expect(h.stored()).toEqual([]);
  });

  it('survives a restart: a new outbox picks up what was saved', async () => {
    const h = harness();
    h.goOffline();
    await h.box.enqueue('k', 1, 'a');
    const after = harness(h.stored());
    await after.box.flush();
    expect(after.sent).toEqual(['a']);
    expect(after.stored()).toEqual([]);
  });

  it('a later change never overtakes an earlier one that is still waiting', async () => {
    const h = harness();
    h.goOffline();
    await h.box.enqueue('k', 1, 'a');
    h.goOnline();
    // 'b' is enqueued while online, but 'a' goes first.
    await h.box.enqueue('k', 2, 'b');
    expect(h.sent).toEqual(['a', 'b']);
  });

  it('re-sending after an unknown outcome is harmless (server idempotency)', async () => {
    const h = harness();
    h.serverSeen.add('a'); // the first attempt reached the server, the reply was lost
    expect(await h.box.enqueue('k', 1, 'a')).toEqual({ state: 'sent', result: { applied: false } });
  });

  it('drops permanently refused changes and carries on with the rest', async () => {
    const h = harness();
    h.rules['a'] = () => ({ status: 'drop', reason: 'BATCH_NOT_ACTIVE' });
    h.goOffline();
    await h.box.enqueue('k', 1, 'a');
    await h.box.enqueue('k', 2, 'b');
    h.goOnline();
    await h.box.flush();
    expect(h.settled.map((s) => [s.id, s.status])).toEqual([
      ['a', 'drop'],
      ['b', 'done'],
    ]);
  });

  it('gives up after too many temporary failures so one bad change cannot block the queue forever', async () => {
    const h = harness();
    h.rules['a'] = () => ({ status: 'retry' });
    await h.box.enqueue('k', 1, 'a');
    await h.box.flush();
    await h.box.flush();
    expect(h.settled).toEqual([{ id: 'a', status: 'drop', late: true }]);
    expect(h.stored()).toEqual([]);
  });

  it('reports size and syncing state; clear() discards and counts', async () => {
    const h = harness();
    const seen: number[] = [];
    h.box.subscribe((n) => seen.push(n));
    h.goOffline();
    await h.box.enqueue('k', 1, 'a');
    await h.box.enqueue('k', 1, 'b');
    expect(seen.at(-1)).toBe(2);
    expect(await h.box.clear()).toBe(2);
    expect(seen.at(-1)).toBe(0);
  });
});

describe('rebasePatch', () => {
  const base = { state: 'PENDING', actualPriceCents: null as number | null, quantity: 1 };
  it('re-applies my change when the server still has my starting value', () => {
    const current = { ...base, quantity: 3 }; // someone else changed only the quantity
    expect(rebasePatch({ state: 'PURCHASED' }, base, current)).toEqual({ patch: { state: 'PURCHASED' }, conflicts: [] });
  });
  it('is a no-op when the server already has my value (lost reply)', () => {
    expect(rebasePatch({ state: 'PURCHASED' }, base, { ...base, state: 'PURCHASED' })).toEqual({ patch: {}, conflicts: [] });
  });
  it('never overwrites someone else’s different change to the same field', () => {
    const r = rebasePatch({ state: 'PURCHASED', actualPriceCents: 150 }, base, { ...base, state: 'REMOVED' });
    expect(r).toEqual({ patch: { actualPriceCents: 150 }, conflicts: ['state'] });
  });
});
