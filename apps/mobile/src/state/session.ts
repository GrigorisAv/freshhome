import { create } from 'zustand';
import type { AuthResponse, UserDto } from '@freshhome/shared';
import { ApiError, isWeb, rawRequest } from '@/lib/http';
import { kv } from '@/lib/kv';
import { clearPwaCaches } from '@/lib/pwa';

const REFRESH_KEY = 'freshhome.refreshToken'; // native only (Keychain)
const USER_KEY = 'freshhome.user';

type Status = 'booting' | 'signedOut' | 'signedIn';

interface SessionState {
  status: Status;
  user: UserDto | null;
  accessToken: string | null;
  accessExpiresAt: number;
  mfa: boolean;
  bootstrap: () => Promise<void>;
  acceptAuth: (auth: AuthResponse) => Promise<void>;
  setUser: (user: UserDto) => void;
  signOut: () => Promise<void>;
  /** Returns a valid access token, refreshing if needed (single-flight). */
  getAccessToken: (force?: boolean) => Promise<string>;
}

let refreshInFlight: Promise<string> | null = null;

/**
 * Web (PWA): the refresh token is an httpOnly cookie the JS never sees; refresh is a
 * same-site POST with the anti-CSRF header. Native: the token lives in the Keychain.
 */
export const useSession = create<SessionState>((set, get) => ({
  status: 'booting',
  user: null,
  accessToken: null,
  accessExpiresAt: 0,
  mfa: false,

  bootstrap: async () => {
    const [refresh, cachedUser] = await Promise.all([isWeb ? Promise.resolve(null) : kv.get(REFRESH_KEY), kv.get(USER_KEY)]);
    if (!isWeb && !refresh) return set({ status: 'signedOut' });
    // Offline-first: a cached profile lets the app open without network (e.g. inside a supermarket).
    if (cachedUser) set({ status: 'signedIn', user: JSON.parse(cachedUser) as UserDto });
    try {
      await get().getAccessToken(true);
    } catch (e) {
      const offline = e instanceof ApiError && (e.isNetwork || e.code === 'API_NOT_CONFIGURED');
      if (offline && cachedUser) return;
      if (offline) return set({ status: 'signedOut' });
      await get().signOut();
    }
  },

  acceptAuth: async (auth) => {
    await Promise.all([
      !isWeb && auth.refreshToken ? kv.set(REFRESH_KEY, auth.refreshToken) : Promise.resolve(),
      kv.set(USER_KEY, JSON.stringify(auth.user)),
    ]);
    set({
      status: 'signedIn',
      user: auth.user,
      mfa: auth.mfa,
      accessToken: auth.accessToken,
      accessExpiresAt: Date.now() + (auth.expiresIn - 30) * 1000,
    });
  },

  setUser: (user) => {
    set({ user });
    void kv.set(USER_KEY, JSON.stringify(user));
  },

  signOut: async () => {
    const refresh = isWeb ? undefined : await kv.get(REFRESH_KEY);
    // Shared devices: the next person to sign in here must not get this account's reminders.
    if (isWeb) {
      await Promise.race([import('@/lib/push').then((m) => m.disablePushOnThisDevice()).catch(() => undefined), new Promise((r) => setTimeout(r, 2000))]);
    }
    // Nothing of this account stays on the device: queued changes and cached lists/pantry go too.
    await import('@/lib/offline').then((m) => m.clearOfflineData()).catch(() => undefined);
    await Promise.all([kv.remove(REFRESH_KEY), kv.remove(USER_KEY), clearPwaCaches()]);
    set({ status: 'signedOut', user: null, accessToken: null, accessExpiresAt: 0, mfa: false });
    // Web: the server clears the httpOnly cookie. Native: the token is revoked by value.
    rawRequest('/auth/logout', { method: 'POST', body: refresh ? { refreshToken: refresh } : {} }).catch(() => undefined);
  },

  getAccessToken: async (force = false) => {
    const { accessToken, accessExpiresAt } = get();
    if (!force && accessToken && Date.now() < accessExpiresAt) return accessToken;
    // Refresh tokens rotate and reuse revokes the session, so concurrent refreshes must share one request.
    refreshInFlight ??= (async () => {
      try {
        let body: { refreshToken?: string } = {};
        if (!isWeb) {
          const refreshToken = await kv.get(REFRESH_KEY);
          if (!refreshToken) throw new ApiError(401, 'UNAUTHORIZED', 'No session');
          body = { refreshToken };
        }
        const auth = await rawRequest<AuthResponse>('/auth/refresh', { method: 'POST', body });
        await get().acceptAuth(auth);
        return auth.accessToken;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  },
}));
