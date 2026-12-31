import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HouseholdDto } from '@freshhome/shared';
import { usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';
import { appApi, householdApi, meApi } from './api';

export const queryKeys = {
  me: ['me'] as const,
  households: ['households'] as const,
};

export function useMe() {
  const signedIn = useSession((s) => s.status === 'signedIn');
  const setUser = useSession((s) => s.setUser);
  return useQuery({
    queryKey: queryKeys.me,
    enabled: signedIn,
    queryFn: async () => {
      const me = await meApi.get();
      setUser(me.user);
      return me;
    },
  });
}

/** The household the app is currently showing (first one by default). */
export function useActiveHousehold(): { household: HouseholdDto | null; isLoading: boolean; error: unknown; refetch: () => void } {
  const q = useMe();
  const activeId = usePreferences((s) => s.activeHouseholdId);
  const households = q.data?.households ?? [];
  const household = households.find((h) => h.id === activeId) ?? households[0] ?? null;
  return { household, isLoading: q.isLoading, error: q.error, refetch: () => void q.refetch() };
}

export function useCreateHousehold() {
  const qc = useQueryClient();
  const setActive = usePreferences((s) => s.setActiveHousehold);
  return useMutation({
    mutationFn: householdApi.create,
    onSuccess: async (h) => {
      setActive(h.id);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useJoinHousehold() {
  const qc = useQueryClient();
  const setActive = usePreferences((s) => s.setActiveHousehold);
  return useMutation({
    mutationFn: householdApi.join,
    onSuccess: async (h) => {
      setActive(h.id);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

/** Public app settings (maintenance, sign-up, announcement, billing on/off). */
export function useAppConfig() {
  return useQuery({ queryKey: ['app-config'], queryFn: appApi.config, staleTime: 5 * 60_000 });
}

/**
 * Are subscriptions switched on? `undefined` while loading. Plan and payment UI shows only
 * when this is `true`, so a private app never flashes a "subscribe" screen.
 */
export function useBillingEnabled(): boolean | undefined {
  return useAppConfig().data?.billingEnabled;
}
