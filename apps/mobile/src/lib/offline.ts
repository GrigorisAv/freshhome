import { dehydrate, hydrate, onlineManager } from '@tanstack/react-query';
import {
  type AddItemInput,
  type DiscardReasonDto,
  type ListCheckoutInput,
  type ListItemDto,
  Outbox,
  type OutboxOp,
  rebasePatch,
  type SendOutcome,
  type UpdateItemInput,
} from '@freshhome/shared';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { toast } from '@/components/Toaster';
import i18n from '@/i18n';
import { request } from './api';
import { errorMessage } from './errors';
import { ApiError } from './http';
import { queryClient } from './queryClient';

const isWeb = Platform.OS === 'web';
const OUTBOX_KEY = 'freshhome.outbox.v1';
const CACHE_KEY = 'freshhome.cache.v1';
/** Only what is needed to shop and check the pantry offline. Never billing, admin or security data. */
const CACHED_ROOTS = new Set(['me', 'lists', 'list', 'inventory', 'suggest']);

// Web (the PWA) keeps the queue and cache in localStorage, scoped to this browser profile
// and cleared on sign-out. Native builds keep it in memory only for now.
const storage = {
  get: (k: string) => (isWeb ? (globalThis.localStorage?.getItem(k) ?? null) : null),
  set: (k: string, v: string) => {
    if (!isWeb) return;
    try {
      globalThis.localStorage?.setItem(k, v);
    } catch {
      /* storage full or blocked: the app still works online */
    }
  },
  remove: (k: string) => (isWeb ? globalThis.localStorage?.removeItem(k) : undefined),
};

// ---------------------------------------------------------------- operations

export type OfflineOp =
  | { kind: 'list.add'; payload: { listId: string; householdId: string; input: AddItemInput & { id: string } } }
  | { kind: 'list.update'; payload: { listId: string; householdId: string; itemId: string; name: string; patch: UpdateItemInput; base: Partial<ListItemDto>; expectedVersion: number } }
  | { kind: 'pantry.consume'; payload: { householdId: string; batchId: string; name: string; quantity?: number } }
  | { kind: 'pantry.discard'; payload: { householdId: string; batchId: string; name: string; reason: DiscardReasonDto } }
  | { kind: 'list.checkout'; payload: { listId: string; householdId: string; body: ListCheckoutInput } };

/** Temporary problems keep the change queued; anything else is a definite answer from the server. */
function classify(e: unknown): SendOutcome {
  if (e instanceof ApiError && (e.isNetwork || e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500 || e.status === 401)) return { status: 'retry', error: e };
  return { status: 'drop', reason: e instanceof ApiError ? e.code : 'UNKNOWN', error: e };
}

async function send(op: OutboxOp): Promise<SendOutcome> {
  const { kind, payload } = op as unknown as OfflineOp;
  try {
    switch (kind) {
      case 'list.add':
        return { status: 'done', result: await request(`/lists/${payload.listId}/items`, { method: 'POST', body: payload.input }) };
      case 'list.update':
        return await sendUpdate(payload);
      case 'pantry.consume':
        // The operation id makes a resend after a lost reply harmless. No version check:
        // "I used one" is still true even if someone else changed the batch meanwhile.
        return { status: 'done', result: await request(`/inventory/${payload.batchId}/consume`, { method: 'POST', body: { ...(payload.quantity ? { quantity: payload.quantity } : {}), operationId: op.id } }) };
      case 'pantry.discard':
        return { status: 'done', result: await request(`/inventory/${payload.batchId}/discard`, { method: 'POST', body: { reason: payload.reason, operationId: op.id } }) };
      case 'list.checkout':
        return { status: 'done', result: await request(`/lists/${payload.listId}/checkout`, { method: 'POST', body: payload.body }) };
    }
  } catch (e) {
    return classify(e);
  }
}

/** Version conflict → re-apply only the fields nobody else changed (see rebasePatch). */
async function sendUpdate(p: Extract<OfflineOp, { kind: 'list.update' }>['payload']): Promise<SendOutcome> {
  let patch = p.patch as Record<string, unknown>;
  let version = p.expectedVersion;
  for (let i = 0; i < 3; i++) {
    try {
      return { status: 'done', result: await request<ListItemDto>(`/list-items/${p.itemId}`, { method: 'PATCH', body: { ...patch, expectedVersion: version } }) };
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'VERSION_CONFLICT') throw e;
      const current = (e.body as { current?: ListItemDto } | undefined)?.current;
      if (!current) throw e;
      const r = rebasePatch(patch, p.base as Record<string, unknown>, current as unknown as Record<string, unknown>);
      if (r.conflicts.length) return { status: 'drop', reason: 'OFFLINE_CONFLICT', result: current };
      if (!Object.keys(r.patch).length) return { status: 'done', result: current };
      patch = r.patch;
      version = current.version;
    }
  }
  return { status: 'drop', reason: 'OFFLINE_CONFLICT' };
}

// ---------------------------------------------------------------- queue + sync state

export const useSync = create<{ pending: number; syncing: boolean; online: boolean }>(() => ({
  pending: 0,
  syncing: false,
  online: typeof navigator === 'undefined' || navigator.onLine !== false,
}));

function refreshAfter(op: OfflineOp) {
  const hh = op.payload.householdId;
  void queryClient.invalidateQueries({ queryKey: ['lists', hh] });
  if ('listId' in op.payload) void queryClient.invalidateQueries({ queryKey: ['list', op.payload.listId] });
  void queryClient.invalidateQueries({ queryKey: ['inventory', hh] });
  if (op.kind === 'list.checkout') void queryClient.invalidateQueries({ queryKey: ['spending', hh] });
}

export const outbox = new Outbox({
  load: async () => {
    const raw = storage.get(OUTBOX_KEY);
    try {
      return raw ? (JSON.parse(raw) as OutboxOp[]) : [];
    } catch {
      return [];
    }
  },
  save: async (ops) => (ops.length ? storage.set(OUTBOX_KEY, JSON.stringify(ops)) : storage.remove(OUTBOX_KEY)),
  send,
  maxAttempts: 30,
  onSettled: (raw, outcome, late) => {
    const op = raw as unknown as OfflineOp;
    if (late) refreshAfter(op);
    if (outcome.status === 'drop' && late) {
      // Something saved offline could not be applied: say what, never fail silently.
      const name = 'name' in op.payload ? op.payload.name : 'input' in op.payload ? op.payload.input.name : '';
      const message =
        outcome.reason === 'OFFLINE_CONFLICT'
          ? i18n.t('offline.conflict', { name })
          : i18n.t('offline.dropped', { name, reason: errorMessage(i18n.t, outcome.error ?? new ApiError(409, outcome.reason, outcome.reason)) });
      toast({ message });
    }
  },
});
outbox.subscribe((pending, syncing) => useSync.setState({ pending, syncing }));

/** Adds a change to the outbox; resolves when it is sent, saved for later, or refused. */
export function submit<K extends OfflineOp['kind']>(kind: K, payload: Extract<OfflineOp, { kind: K }>['payload'], id: string) {
  return outbox.enqueue(kind, payload, id);
}

let started = false;
/** Call once after sign-in: syncs on reconnect, when the app comes back, and every 20 s while changes wait. */
export function startOfflineSync(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const kick = () => void outbox.flush();
  window.addEventListener?.('online', () => {
    useSync.setState({ online: true });
    kick();
  });
  window.addEventListener?.('offline', () => useSync.setState({ online: false }));
  onlineManager.subscribe((online) => {
    useSync.setState({ online });
    if (online) kick();
  });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && kick());
  setInterval(() => useSync.getState().pending > 0 && kick(), 20_000);
  kick();
}

// ---------------------------------------------------------------- persisted cache

let persistTimer: ReturnType<typeof setTimeout> | null = null;

/** Restores the last lists/pantry the user saw, so the app opens with them even without signal. */
export function restoreCache(userId: string): void {
  const raw = storage.get(CACHE_KEY);
  if (!raw) return;
  try {
    const saved = JSON.parse(raw) as { userId: string; savedAt: number; state: unknown };
    // Another account's data, or older than a week: never show it.
    if (saved.userId !== userId || Date.now() - saved.savedAt > 7 * 86_400_000) return storage.remove(CACHE_KEY);
    hydrate(queryClient, saved.state as Parameters<typeof hydrate>[1]);
  } catch {
    storage.remove(CACHE_KEY);
  }
}

/** Keeps the cache snapshot up to date (debounced). */
export function persistCache(userId: string): () => void {
  const unsub = queryClient.getQueryCache().subscribe(() => {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const state = dehydrate(queryClient, {
        shouldDehydrateQuery: (q) => q.state.status === 'success' && CACHED_ROOTS.has(String(q.queryKey[0])),
      });
      storage.set(CACHE_KEY, JSON.stringify({ userId, savedAt: Date.now(), state }));
    }, 1000);
  });
  return () => {
    unsub();
    if (persistTimer) clearTimeout(persistTimer);
  };
}

/** Sign-out: forget the queue and the cached data on this device. Returns unsent changes discarded. */
export async function clearOfflineData(): Promise<number> {
  const n = await outbox.clear();
  storage.remove(CACHE_KEY);
  return n;
}

/** Turns an outbox result into what a mutation returns: the server result, null when saved for later, or an error. */
export function unwrap<T>(r: import('@freshhome/shared').EnqueueResult): T | null {
  if (r.state === 'sent') return r.result as T;
  if (r.state === 'queued') return null;
  if (r.error instanceof ApiError) throw r.error;
  throw new ApiError(409, r.reason, r.reason);
}
