import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PriceComparisonDto,
  AddItemInput,
  AddItemResult,
  ItemSuggestionDto,
  ListDetailDto,
  ListItemDto,
  ListSummaryDto,
  UpdateItemInput,
} from '@freshhome/shared';
import { categorizeProductName, formatDisplayDate } from '@freshhome/shared';
import { toast } from '@/components/Toaster';
import i18n from '@/i18n';
import { useSession } from '@/state/session';
import { request } from './api';
import { errorMessage } from './errors';
import { ApiError } from './http';
import { submit, unwrap } from './offline';

export const listKeys = {
  all: (householdId: string) => ['lists', householdId] as const,
  one: (listId: string) => ['list', listId] as const,
  suggest: (householdId: string, q: string) => ['suggest', householdId, q] as const,
};

export const listsApi = {
  lists: (householdId: string) => request<ListSummaryDto[]>(`/households/${householdId}/lists`),
  create: (householdId: string, name: string) => request<ListSummaryDto>(`/households/${householdId}/lists`, { method: 'POST', body: { name } }),
  get: (listId: string) => request<ListDetailDto>(`/lists/${listId}`),
  priceComparison: (listId: string) => request<PriceComparisonDto>(`/lists/${listId}/price-comparison`),
  duplicate: (listId: string, name: string) => request<ListSummaryDto>(`/lists/${listId}/duplicate`, { method: 'POST', body: { name } }),
  addItem: (listId: string, body: AddItemInput) => request<AddItemResult>(`/lists/${listId}/items`, { method: 'POST', body }),
  updateItem: (itemId: string, body: UpdateItemInput) => request<ListItemDto>(`/list-items/${itemId}`, { method: 'PATCH', body }),
  clearPurchased: (listId: string) => request<{ cleared: number }>(`/lists/${listId}/clear-purchased`, { method: 'POST' }),
  suggestions: (householdId: string, q: string) =>
    request<ItemSuggestionDto[]>(`/households/${householdId}/item-suggestions?q=${encodeURIComponent(q)}`),
};

/** RFC 4122 v4 id generated on the device, used as an idempotency key for adds. */
export function newId(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const useLists = (householdId: string | undefined) =>
  useQuery({ queryKey: listKeys.all(householdId ?? ''), queryFn: () => listsApi.lists(householdId!), enabled: !!householdId });

export const useList = (listId: string | undefined) =>
  useQuery({ queryKey: listKeys.one(listId ?? ''), queryFn: () => listsApi.get(listId!), enabled: !!listId });

export const useSuggestions = (householdId: string | undefined, q: string) =>
  useQuery({
    queryKey: listKeys.suggest(householdId ?? '', q),
    queryFn: () => listsApi.suggestions(householdId!, q),
    enabled: !!householdId,
    staleTime: 60_000,
  });

/** Recomputes the summary numbers after an optimistic change. */
function recount(list: ListDetailDto): ListDetailDto {
  let total = 0;
  let unpriced = 0;
  for (const i of list.items) {
    const p = i.actualPriceCents ?? i.estimatedPriceCents;
    if (p == null) unpriced++;
    else total += Math.round(p * i.quantity);
  }
  return {
    ...list,
    pending: list.items.filter((i) => i.state === 'PENDING').length,
    purchased: list.items.filter((i) => i.state === 'PURCHASED').length,
    estimatedTotalCents: total,
    unpricedItems: unpriced,
  };
}

export function useAddItem(listId: string, householdId: string) {
  const qc = useQueryClient();
  const me = useSession((s) => s.user);
  return useMutation({
    // Through the outbox: offline, the item is saved on the device and sent when the connection is back.
    mutationFn: async (input: AddItemInput & { id: string }): Promise<AddItemResult> => {
      const r = unwrap<AddItemResult>(await submit('list.add', { listId, householdId, input }, input.id));
      if (r) return r;
      const local = qc.getQueryData<ListDetailDto>(listKeys.one(listId))?.items.find((i) => i.id === input.id);
      return { item: local ?? ({ id: input.id, listId, name: input.name, categoryCode: input.categoryCode ?? categorizeProductName(input.name), quantity: input.quantity ?? 1, unit: input.unit ?? 'PIECE', note: null, state: 'PENDING', estimatedPriceCents: null, actualPriceCents: null, position: 0, version: 1, addedBy: null, purchasedBy: null, purchasedAt: null, createdAt: new Date().toISOString() } as ListItemDto), merged: false };
    },
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: listKeys.one(listId) });
      const prev = qc.getQueryData<ListDetailDto>(listKeys.one(listId));
      if (prev) {
        const optimistic: ListItemDto = {
          id: input.id,
          listId,
          name: input.name.trim(),
          categoryCode: input.categoryCode ?? categorizeProductName(input.name),
          quantity: input.quantity ?? 1,
          unit: input.unit ?? 'PIECE',
          note: input.note ?? null,
          state: 'PENDING',
          estimatedPriceCents: input.estimatedPriceCents ?? null,
          actualPriceCents: null,
          position: prev.items.length,
          version: 1,
          addedBy: me ? { id: me.id, displayName: me.displayName } : null,
          purchasedBy: null,
          purchasedAt: null,
          createdAt: new Date().toISOString(),
        };
        qc.setQueryData(listKeys.one(listId), recount({ ...prev, items: [...prev.items, optimistic] }));
      }
      return { prev };
    },
    onSuccess: (r, input) => {
      qc.setQueryData<ListDetailDto>(listKeys.one(listId), (cur) => {
        if (!cur) return cur;
        // Merged into an existing row: drop the optimistic one and update the existing.
        const items = cur.items.filter((i) => i.id !== input.id && i.id !== r.item.id);
        return recount({ ...cur, items: [...items, r.item].sort((a, b) => a.position - b.position) });
      });
      // Already at home → a gentle hint (the item is still on the list; the household decides).
      if (r.alreadyHave) {
        const qty = formatQuantity(r.alreadyHave.quantity, r.alreadyHave.unit);
        toast({ message: r.alreadyHave.nearestExpiry ? i18n.t('pantry.alreadyHaveUntil', { qty, date: formatDisplayDate(r.alreadyHave.nearestExpiry) }) : i18n.t('pantry.alreadyHave', { qty }) });
      } else if (r.merged) toast({ message: i18n.t('lists.merged', { name: r.item.name }) });
    },
    onError: (e, _input, c) => {
      if (c?.prev) qc.setQueryData(listKeys.one(listId), c.prev);
      toast({ message: errorMessage(i18n.t, e) });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: listKeys.all(householdId) });
      void qc.invalidateQueries({ queryKey: ['suggest', householdId] });
    },
  });
}

export function useUpdateItem(listId: string, householdId: string) {
  const qc = useQueryClient();
  const me = useSession((s) => s.user);
  return useMutation({
    mutationFn: async ({ item, patch }: { item: ListItemDto; patch: UpdateItemInput }): Promise<ListItemDto> => {
      // Remember what each changed field was, so a later conflict can be resolved field by field.
      const base = Object.fromEntries(Object.keys(patch).map((k) => [k, (item as unknown as Record<string, unknown>)[k] ?? null])) as Partial<ListItemDto>;
      const r = unwrap<ListItemDto>(await submit('list.update', { listId, householdId, itemId: item.id, name: item.name, patch, base, expectedVersion: item.version }, newId()));
      if (r) return r;
      return qc.getQueryData<ListDetailDto>(listKeys.one(listId))?.items.find((i) => i.id === item.id) ?? ({ ...item, ...patch } as ListItemDto);
    },
    onMutate: async ({ item, patch }) => {
      await qc.cancelQueries({ queryKey: listKeys.one(listId) });
      const prev = qc.getQueryData<ListDetailDto>(listKeys.one(listId));
      if (prev) {
        const next: ListItemDto = {
          ...item,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
          ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
          ...(patch.note !== undefined ? { note: patch.note } : {}),
          ...(patch.estimatedPriceCents !== undefined ? { estimatedPriceCents: patch.estimatedPriceCents } : {}),
          ...(patch.actualPriceCents !== undefined ? { actualPriceCents: patch.actualPriceCents } : {}),
          ...(patch.state !== undefined
            ? {
                state: patch.state,
                purchasedBy: patch.state === 'PURCHASED' && me ? { id: me.id, displayName: me.displayName } : patch.state === 'PENDING' ? null : item.purchasedBy,
              }
            : {}),
        };
        const items = patch.state === 'REMOVED' ? prev.items.filter((i) => i.id !== item.id) : prev.items.map((i) => (i.id === item.id ? next : i));
        qc.setQueryData(listKeys.one(listId), recount({ ...prev, items }));
      }
      return { prev };
    },
    onSuccess: (updated) => {
      qc.setQueryData<ListDetailDto>(listKeys.one(listId), (cur) => {
        if (!cur) return cur;
        const items = updated.state === 'REMOVED' ? cur.items.filter((i) => i.id !== updated.id) : cur.items.some((i) => i.id === updated.id) ? cur.items.map((i) => (i.id === updated.id ? updated : i)) : [...cur.items, updated];
        return recount({ ...cur, items });
      });
    },
    onError: (e, _v, c) => {
      if (e instanceof ApiError && (e.code === 'VERSION_CONFLICT' || e.code === 'OFFLINE_CONFLICT')) {
        // Someone else changed it first: show the server's version, never overwrite silently.
        void qc.invalidateQueries({ queryKey: listKeys.one(listId) });
        toast({ message: i18n.t('errors.VERSION_CONFLICT') });
        return;
      }
      if (c?.prev) qc.setQueryData(listKeys.one(listId), c.prev);
      toast({ message: errorMessage(i18n.t, e) });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: listKeys.all(householdId) }),
  });
}

export function useClearPurchased(listId: string, householdId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => listsApi.clearPurchased(listId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: listKeys.one(listId) });
      void qc.invalidateQueries({ queryKey: listKeys.all(householdId) });
    },
  });
}

/** "1,5 kg", "2 τεμ." — locale-aware quantity + unit label. */
export function formatQuantity(q: number, unit: ListItemDto['unit']): string {
  const n = new Intl.NumberFormat(i18n.language === 'en' ? 'en-GB' : 'el-GR', { maximumFractionDigits: 3 }).format(q);
  return `${n} ${i18n.t(`lists.units.${unit}`)}`;
}

/** "1,59" / "1.59" → cents; empty → null; invalid → undefined. */
export function parsePriceInput(v: string): number | null | undefined {
  const s = v.trim().replace(/\s|€/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
  return Math.round(Number(s) * 100);
}
