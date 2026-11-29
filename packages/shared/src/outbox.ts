/**
 * Offline outbox: an ordered, persisted queue of changes made while the network
 * is unreliable (typically inside a supermarket).
 *
 *  - Every change is written to storage BEFORE it is sent, so closing the app never loses it.
 *  - Changes are sent strictly in order, one at a time; a network failure stops the
 *    queue and the change stays first in line.
 *  - Every operation is idempotent on the server (client ids, operation ids, checkout
 *    keys, version checks), so re-sending after an unknown outcome is safe.
 *  - The engine has no React, storage or HTTP dependencies — the app injects them.
 */

export interface OutboxOp<P = unknown> {
  /** Unique id; also used as the server idempotency key where the API supports one. */
  id: string;
  kind: string;
  payload: P;
  createdAt: number;
  attempts: number;
}

/** What sending one operation led to. */
export type SendOutcome =
  /** Applied (or was already applied) on the server. */
  | { status: 'done'; result?: unknown }
  /** Temporary problem (offline, timeout, 5xx, rate limit): keep it and stop for now. */
  | { status: 'retry'; error?: unknown }
  /** Permanent: the server refused it or it no longer applies. Removed from the queue. */
  | { status: 'drop'; reason: string; error?: unknown; result?: unknown };

/** What the code that enqueued an operation gets back. */
export type EnqueueResult =
  | { state: 'sent'; result?: unknown }
  /** Saved on the device; it will be sent automatically when the connection is back. */
  | { state: 'queued' }
  | { state: 'dropped'; reason: string; error?: unknown };

export interface OutboxOptions {
  load: () => Promise<OutboxOp[]>;
  save: (ops: OutboxOp[]) => Promise<void>;
  send: (op: OutboxOp) => Promise<SendOutcome>;
  /** Called for every operation that leaves the queue, including ones sent in a later flush. */
  onSettled?: (op: OutboxOp, outcome: SendOutcome, late: boolean) => void;
  /** Stop retrying an operation after this many temporary failures (it is then dropped). */
  maxAttempts?: number;
}

export class Outbox {
  private ops: OutboxOp[] = [];
  private loaded: Promise<void> | null = null;
  private flushing: Promise<void> | null = null;
  private waiters = new Map<string, (r: EnqueueResult) => void>();
  private listeners = new Set<(size: number, syncing: boolean) => void>();
  private syncing = false;

  constructor(private readonly o: OutboxOptions) {}

  private ensureLoaded(): Promise<void> {
    this.loaded ??= this.o.load().then((ops) => {
      // Keep anything enqueued before loading finished, after the stored (older) ones.
      const known = new Set(ops.map((x) => x.id));
      this.ops = [...ops, ...this.ops.filter((x) => !known.has(x.id))];
    });
    return this.loaded;
  }

  private emit() {
    for (const l of this.listeners) l(this.ops.length, this.syncing);
  }

  subscribe(listener: (size: number, syncing: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.ops.length, this.syncing);
    return () => this.listeners.delete(listener);
  }

  async pending(): Promise<OutboxOp[]> {
    await this.ensureLoaded();
    return [...this.ops];
  }

  /** Persists the operation, then tries to send the queue. Resolves once this operation is sent, dropped or parked. */
  async enqueue<P>(kind: string, payload: P, id: string): Promise<EnqueueResult> {
    await this.ensureLoaded();
    if (!this.ops.some((x) => x.id === id)) {
      this.ops.push({ id, kind, payload, createdAt: Date.now(), attempts: 0 });
      await this.o.save(this.ops);
      this.emit();
    }
    const result = new Promise<EnqueueResult>((resolve) => this.waiters.set(id, resolve));
    void this.flush();
    return result;
  }

  /** Sends queued operations in order until the queue is empty or the network fails. Single-flight. */
  flush(): Promise<void> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
      this.syncing = false;
      this.emit();
    });
    return this.flushing;
  }

  private settle(op: OutboxOp, r: EnqueueResult, outcome: SendOutcome | null) {
    const w = this.waiters.get(op.id);
    if (w) {
      this.waiters.delete(op.id);
      w(r);
    }
    if (outcome) this.o.onSettled?.(op, outcome, !w);
  }

  private async run(): Promise<void> {
    await this.ensureLoaded();
    this.syncing = this.ops.length > 0;
    this.emit();
    while (this.ops.length) {
      const op = this.ops[0]!;
      let outcome: SendOutcome;
      try {
        outcome = await this.o.send(op);
      } catch (error) {
        outcome = { status: 'retry', error };
      }
      if (outcome.status === 'retry') {
        op.attempts += 1;
        if (op.attempts >= (this.o.maxAttempts ?? 50)) {
          outcome = { status: 'drop', reason: 'TOO_MANY_ATTEMPTS', error: outcome.error };
        } else {
          await this.o.save(this.ops);
          // Everything still waiting is now "saved on the device".
          for (const x of this.ops) this.settle(x, { state: 'queued' }, null);
          return;
        }
      }
      this.ops.shift();
      await this.o.save(this.ops);
      this.emit();
      this.settle(op, outcome.status === 'done' ? { state: 'sent', result: outcome.result } : { state: 'dropped', reason: outcome.reason, error: outcome.error }, outcome);
    }
  }

  /** Forgets everything (sign-out). Returns how many unsent changes were discarded. */
  async clear(): Promise<number> {
    await this.ensureLoaded();
    const n = this.ops.length;
    for (const op of this.ops) this.settle(op, { state: 'dropped', reason: 'CLEARED' }, null);
    this.ops = [];
    await this.o.save(this.ops);
    this.emit();
    return n;
  }
}

/**
 * Re-applies an offline edit on top of what the server has now (after a version conflict).
 * For each field: if the server still has the value we started from, our change applies;
 * if it already has our value, nothing to do; if someone changed it to something else,
 * theirs wins and the field is reported as a conflict (never silently overwritten).
 */
export function rebasePatch<T extends Record<string, unknown>>(
  patch: Partial<T>,
  base: Partial<T>,
  current: T,
): { patch: Partial<T>; conflicts: Array<keyof T> } {
  const out: Partial<T> = {};
  const conflicts: Array<keyof T> = [];
  for (const key of Object.keys(patch) as Array<keyof T>) {
    const mine = patch[key];
    const now = current[key];
    if (same(now, mine)) continue;
    if (same(now, base[key])) out[key] = mine;
    else conflicts.push(key);
  }
  return { patch: out, conflicts };
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
