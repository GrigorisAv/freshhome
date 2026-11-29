import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddBatchInput,
  BatchDto,
  BatchMutationResult,
  CheckoutResultDto,
  DiscardReasonDto,
  InventoryDto,
  ListCheckoutInput,
  StorageLocationDto,
  UpdateBatchInput,
} from '@freshhome/shared';
import { isValidCalendarDate, toIsoDate } from '@freshhome/shared';
import type { TFunction } from 'i18next';
import { toast } from '@/components/Toaster';
import i18n from '@/i18n';
import { request } from './api';
import { errorMessage } from './errors';
import { ApiError } from './http';
import { submit, unwrap } from './offline';

export const inventoryKeys = { one: (householdId: string) => ['inventory', householdId] as const };

export const inventoryApi = {
  get: (householdId: string) => request<InventoryDto>(`/households/${householdId}/inventory`),
  add: (householdId: string, body: AddBatchInput) => request<BatchMutationResult>(`/households/${householdId}/inventory`, { method: 'POST', body }),
  update: (batchId: string, body: UpdateBatchInput) => request<BatchMutationResult>(`/inventory/${batchId}`, { method: 'PATCH', body }),
  consume: (batchId: string, body: { quantity?: number; operationId?: string; expectedVersion?: number }) =>
    request<BatchMutationResult>(`/inventory/${batchId}/consume`, { method: 'POST', body }),
  discard: (batchId: string, body: { reason: DiscardReasonDto; quantity?: number; operationId?: string; expectedVersion?: number }) =>
    request<BatchMutationResult>(`/inventory/${batchId}/discard`, { method: 'POST', body }),
  undo: (transactionId: string) => request<BatchMutationResult>(`/inventory-transactions/${transactionId}/undo`, { method: 'POST' }),
  setMinimum: (productId: string, minimumQuantity: number | null) =>
    request<{ productId: string; minimumQuantity: number | null }>(`/products/${productId}/minimum`, { method: 'PUT', body: { minimumQuantity } }),
  checkout: (listId: string, body: ListCheckoutInput) => request<CheckoutResultDto>(`/lists/${listId}/checkout`, { method: 'POST', body }),
};

export const useInventory = (householdId: string | undefined) =>
  useQuery({ queryKey: inventoryKeys.one(householdId ?? ''), queryFn: () => inventoryApi.get(householdId!), enabled: !!householdId });

export function locationLabel(t: TFunction, l: StorageLocationDto | undefined): string {
  if (!l) return t('pantry.noLocation');
  return l.kind === 'CUSTOM' ? (l.customName ?? '') : t(`locations.${l.kind}`);
}

/** "Λήγει σε 2 μέρες" / "Έληξε χθες" — always relative to the household's date. */
export function expiryLabel(t: TFunction, b: Pick<BatchDto, 'daysLeft' | 'expirationPending' | 'expiresOn'>): string {
  if (b.daysLeft == null) return b.expirationPending ? t('pantry.datePending') : t('pantry.noDate');
  if (b.daysLeft < 0) return t('pantry.expiredAgo', { count: -b.daysLeft });
  if (b.daysLeft === 0) return t('pantry.expiresToday');
  return t('pantry.expiresIn', { count: b.daysLeft });
}

/**
 * Parses what the user typed as a European date (DD/MM/YYYY, D/M/YY, DD.MM.YYYY, DD-MM-YYYY).
 * Returns the ISO date, null for empty, or 'invalid'. Never fills in missing parts.
 */
export function parseDateInput(raw: string): string | null | 'invalid' {
  const v = raw.trim();
  if (!v) return null;
  const m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/.exec(v);
  if (!m) return 'invalid';
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (!isValidCalendarDate(year, month, day)) return 'invalid';
  return toIsoDate(year, month, day);
}

export const isoToInput = (iso: string | null): string => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Mutations for one household's pantry. Each success offers a one-tap undo where it makes sense. */
export function usePantryActions(householdId: string) {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: inventoryKeys.one(householdId) });
  const onError = (e: unknown) => {
    refresh();
    toast({ message: e instanceof ApiError && e.code === 'VERSION_CONFLICT' ? i18n.t('pantry.conflict') : errorMessage(i18n.t, e) });
  };
  const undo = useMutation({
    mutationFn: (transactionId: string) => inventoryApi.undo(transactionId),
    onSuccess: () => {
      refresh();
      toast({ message: i18n.t('pantry.undone') });
    },
    onError,
  });
  /** Saved for later: show the effect now (the server result replaces it after syncing). */
  const applyLocally = (batch: BatchDto, used: number): BatchMutationResult => {
    const left = Math.max(0, Math.round((batch.quantity - used) * 1000) / 1000);
    const next: BatchDto = { ...batch, quantity: left, status: left > 0 ? batch.status : 'CONSUMED' };
    qc.setQueryData<InventoryDto>(inventoryKeys.one(householdId), (cur) =>
      cur ? { ...cur, batches: left > 0 ? cur.batches.map((b) => (b.id === batch.id ? next : b)) : cur.batches.filter((b) => b.id !== batch.id) } : cur,
    );
    return { batch: next, transactionId: null };
  };
  const offerUndo = (message: string, r: BatchMutationResult) =>
    toast({ message, ...(r.transactionId ? { actionLabel: i18n.t('lists.undo'), onAction: () => undo.mutate(r.transactionId!) } : {}) });

  const add = useMutation({ mutationFn: (input: AddBatchInput) => inventoryApi.add(householdId, input), onSuccess: refresh, onError });
  const update = useMutation({
    mutationFn: ({ batch, patch }: { batch: BatchDto; patch: UpdateBatchInput }) => inventoryApi.update(batch.id, { ...patch, expectedVersion: batch.version }),
    onSuccess: refresh,
    onError,
  });
  const consume = useMutation({
    // Through the outbox: works offline (the operation id makes a resend harmless).
    mutationFn: async ({ batch, quantity, operationId }: { batch: BatchDto; quantity?: number; operationId: string }): Promise<BatchMutationResult> => {
      const r = unwrap<BatchMutationResult>(await submit('pantry.consume', { householdId, batchId: batch.id, name: batch.name, ...(quantity ? { quantity } : {}) }, operationId));
      return r ?? applyLocally(batch, quantity ?? batch.quantity);
    },
    onSuccess: (r, v) => {
      if (r.transactionId) refresh();
      offerUndo(r.batch.quantity > 0 ? i18n.t('pantry.usedSome', { name: v.batch.name }) : i18n.t('pantry.usedAll', { name: v.batch.name }), r);
    },
    onError,
  });
  const discard = useMutation({
    mutationFn: async ({ batch, reason, operationId }: { batch: BatchDto; reason: DiscardReasonDto; operationId: string }): Promise<BatchMutationResult> => {
      const r = unwrap<BatchMutationResult>(await submit('pantry.discard', { householdId, batchId: batch.id, name: batch.name, reason }, operationId));
      return r ?? applyLocally(batch, batch.quantity);
    },
    onSuccess: (r, v) => {
      if (r.transactionId) refresh();
      offerUndo(i18n.t('pantry.discarded', { name: v.batch.name }), r);
    },
    onError,
  });
  const setMinimum = useMutation({ mutationFn: (v: { productId: string; minimumQuantity: number | null }) => inventoryApi.setMinimum(v.productId, v.minimumQuantity), onSuccess: refresh, onError });
  return { add, update, consume, discard, undo, setMinimum };
}
