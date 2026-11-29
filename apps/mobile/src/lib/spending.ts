import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AddPurchaseInput, BudgetPeriodDto, SetBudgetInput, SpendingSummaryDto, UpdatePurchaseInput } from '@freshhome/shared';
import { parseIsoDate } from '@freshhome/shared';
import { toast } from '@/components/Toaster';
import i18n, { intlLocale } from '@/i18n';
import { request } from './api';
import { errorMessage } from './errors';

export const spendingKeys = {
  all: (householdId: string) => ['spending', householdId] as const,
  one: (householdId: string, period: BudgetPeriodDto, offset: number) => ['spending', householdId, period, offset] as const,
};

export const spendingApi = {
  summary: (householdId: string, period: BudgetPeriodDto, offset: number) =>
    request<SpendingSummaryDto>(`/households/${householdId}/spending?period=${period}&offset=${offset}`),
  setBudget: (householdId: string, body: SetBudgetInput) => request<{ budget: SpendingSummaryDto['budget'] }>(`/households/${householdId}/budget`, { method: 'PUT', body }),
  addPurchase: (householdId: string, body: AddPurchaseInput) => request<{ id: string; created: boolean }>(`/households/${householdId}/purchases`, { method: 'POST', body }),
  updatePurchase: (id: string, body: UpdatePurchaseInput) => request<{ id: string }>(`/purchases/${id}`, { method: 'PATCH', body }),
  deletePurchase: (id: string) => request<{ deleted: true }>(`/purchases/${id}`, { method: 'DELETE' }),
};

export const useSpending = (householdId: string | undefined, period: BudgetPeriodDto, offset: number) =>
  useQuery({
    queryKey: spendingKeys.one(householdId ?? '', period, offset),
    queryFn: () => spendingApi.summary(householdId!, period, offset),
    enabled: !!householdId,
    placeholderData: (prev) => prev,
  });

export function useSpendingActions(householdId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: spendingKeys.all(householdId) });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const onError = (e: unknown) => toast({ message: errorMessage(i18n.t, e) });
  return {
    setBudget: useMutation({ mutationFn: (b: SetBudgetInput) => spendingApi.setBudget(householdId, b), onSuccess: refresh, onError }),
    addPurchase: useMutation({ mutationFn: (b: AddPurchaseInput) => spendingApi.addPurchase(householdId, b), onSuccess: refresh, onError }),
    updatePurchase: useMutation({ mutationFn: (v: { id: string; body: UpdatePurchaseInput }) => spendingApi.updatePurchase(v.id, v.body), onSuccess: refresh, onError }),
    deletePurchase: useMutation({ mutationFn: (id: string) => spendingApi.deletePurchase(id), onSuccess: refresh, onError }),
  };
}

/** "Νοέμβριος 2026" or "23–29 Νοε" — the label of a budget period. */
export function periodLabel(period: BudgetPeriodDto, start: string, end: string): string {
  const loc = intlLocale();
  const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
  if (period === 'MONTH') {
    const s = new Intl.DateTimeFormat(loc, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(d(start));
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const sameMonth = parseIsoDate(start).month === parseIsoDate(end).month;
  const a = new Intl.DateTimeFormat(loc, { timeZone: 'UTC', day: 'numeric', ...(sameMonth ? {} : { month: 'short' }) }).format(d(start));
  const b = new Intl.DateTimeFormat(loc, { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d(end));
  return `${a}–${b}`;
}

/** Short label for chart columns: "Νοε" for months, "23/11" for weeks. */
export function shortPeriodLabel(period: BudgetPeriodDto, start: string): string {
  const d = new Date(`${start}T00:00:00Z`);
  if (period === 'MONTH') return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: 'short' }).format(d);
  const { day, month } = parseIsoDate(start);
  return `${day}/${month}`;
}

export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
}
