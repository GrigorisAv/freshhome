import { create } from 'zustand';
import type { SupportedLocale } from '@freshhome/shared';
import { kv } from '@/lib/kv';

export type AppearancePreference = 'system' | 'light' | 'dark';

interface PreferencesState {
  hydrated: boolean;
  appearance: AppearancePreference;
  /** null → follow the account / device language. */
  language: SupportedLocale | null;
  activeHouseholdId: string | null;
  hydrate: () => Promise<void>;
  setAppearance: (a: AppearancePreference) => void;
  setLanguage: (l: SupportedLocale) => void;
  setActiveHousehold: (id: string | null) => void;
}

const KEY = 'freshhome.preferences.v1';

export const usePreferences = create<PreferencesState>((set, get) => {
  const persist = () => {
    const { appearance, language, activeHouseholdId } = get();
    void kv.set(KEY, JSON.stringify({ appearance, language, activeHouseholdId }));
  };
  return {
    hydrated: false,
    appearance: 'system',
    language: null,
    activeHouseholdId: null,
    hydrate: async () => {
      try {
        const raw = await kv.get(KEY);
        if (raw) {
          const p = JSON.parse(raw) as Partial<PreferencesState>;
          set({
            appearance: p.appearance ?? 'system',
            language: p.language ?? null,
            activeHouseholdId: p.activeHouseholdId ?? null,
          });
        }
      } finally {
        set({ hydrated: true });
      }
    },
    setAppearance: (appearance) => {
      set({ appearance });
      persist();
    },
    setLanguage: (language) => {
      set({ language });
      persist();
    },
    setActiveHousehold: (activeHouseholdId) => {
      set({ activeHouseholdId });
      persist();
    },
  };
});
