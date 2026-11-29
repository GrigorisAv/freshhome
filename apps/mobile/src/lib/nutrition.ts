import { useQuery } from '@tanstack/react-query';
import type { AllergenWatchDto, AllergenWatchInput, LinkBarcodeInput, NutritionOverviewDto, ProductInfoDto } from '@freshhome/shared';
import { request } from './api';

export const nutritionKeys = {
  product: (householdId: string, code: string) => ['product', householdId, code] as const,
  overview: (householdId: string) => ['nutrition', householdId] as const,
  watch: ['allergen-watch'] as const,
};

export const nutritionApi = {
  lookup: (householdId: string, code: string) => request<ProductInfoDto>(`/households/${householdId}/products/lookup?code=${encodeURIComponent(code)}`),
  link: (householdId: string, body: LinkBarcodeInput) => request<ProductInfoDto>(`/households/${householdId}/barcodes`, { method: 'POST', body }),
  overview: (householdId: string) => request<NutritionOverviewDto>(`/households/${householdId}/nutrition`),
  watch: () => request<AllergenWatchDto>('/me/allergen-watch'),
  setWatch: (body: AllergenWatchInput) => request<AllergenWatchDto>('/me/allergen-watch', { method: 'PUT', body }),
};

export const useProduct = (householdId: string | undefined, code: string | undefined) =>
  useQuery({
    queryKey: nutritionKeys.product(householdId ?? '', code ?? ''),
    queryFn: () => nutritionApi.lookup(householdId!, code!),
    enabled: !!householdId && !!code,
    staleTime: 10 * 60_000,
    retry: false,
  });

export const useNutritionOverview = (householdId: string | undefined) =>
  useQuery({ queryKey: nutritionKeys.overview(householdId ?? ''), queryFn: () => nutritionApi.overview(householdId!), enabled: !!householdId });

/** Official Nutri-Score colours; text colour chosen for contrast on each. */
export const NUTRI_COLORS: Record<string, { bg: string; fg: string }> = {
  a: { bg: '#038141', fg: '#FFFFFF' },
  b: { bg: '#85BB2F', fg: '#0B1F12' },
  c: { bg: '#FECB02', fg: '#0B1F12' },
  d: { bg: '#EE8100', fg: '#0B1F12' },
  e: { bg: '#E63E11', fg: '#FFFFFF' },
};
