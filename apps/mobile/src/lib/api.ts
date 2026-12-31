import type {
  AuthResponse,
  EntitlementDto,
  HouseholdDto,
  InvitationDto,
  LoginResponse,
  PublicPlanDto,
  UserDto,
} from '@freshhome/shared';
import { useSession } from '@/state/session';
import { ApiError, rawRequest, type RequestOptions } from './http';

/** Authenticated request with one transparent retry after a token refresh. */
export async function request<T>(path: string, opts: Omit<RequestOptions, 'token'> = {}): Promise<T> {
  const session = useSession.getState();
  const token = await session.getAccessToken();
  try {
    return await rawRequest<T>(path, { ...opts, token });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      try {
        const fresh = await session.getAccessToken(true);
        return await rawRequest<T>(path, { ...opts, token: fresh });
      } catch (inner) {
        if (inner instanceof ApiError && (inner.status === 401 || inner.code === 'INVALID_REFRESH_TOKEN')) {
          await session.signOut();
        }
        throw inner;
      }
    }
    if (e instanceof ApiError && e.code === 'ACCOUNT_SUSPENDED') await session.signOut();
    throw e;
  }
}

export const authApi = {
  capabilities: () => rawRequest<{ appleSignIn: boolean; passwordResetEmail: boolean }>('/auth/capabilities'),
  register: (body: { email: string; password: string; displayName: string; locale: 'el' | 'en' }) =>
    rawRequest<AuthResponse>('/auth/register', { method: 'POST', body }),
  login: (body: { email: string; password: string; rememberMe?: boolean }) =>
    rawRequest<LoginResponse>('/auth/login', { method: 'POST', body }),
  verifyMfa: (body: { mfaToken: string; code: string }) => rawRequest<AuthResponse>('/auth/mfa/verify', { method: 'POST', body }),
  apple: (body: { identityToken: string; displayName?: string }) =>
    rawRequest<AuthResponse>('/auth/apple', { method: 'POST', body }),
  forgotPassword: (email: string) => rawRequest<{ accepted: true }>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token: string, password: string) =>
    rawRequest<void>('/auth/reset-password', { method: 'POST', body: { token, password } }),
  verifyEmail: (token: string) => rawRequest<void>('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerification: () => request<{ accepted: true }>('/auth/resend-verification', { method: 'POST' }),
};

export interface MeResponse {
  user: UserDto;
  households: HouseholdDto[];
  entitlement: EntitlementDto;
  preferences: null | { onboardingCompleted: boolean };
}

export const meApi = {
  get: () => request<MeResponse>('/me'),
  update: (body: { displayName?: string; locale?: 'el' | 'en' }) => request<UserDto>('/me', { method: 'PATCH', body }),
  export: () => request<unknown>('/me/export'),
  remove: () => request<void>('/me', { method: 'DELETE' }),
};

export const householdApi = {
  list: () => request<HouseholdDto[]>('/households'),
  create: (body: { name: string; timezone?: string }) => request<HouseholdDto>('/households', { method: 'POST', body }),
  join: (code: string) => request<HouseholdDto>('/households/join', { method: 'POST', body: { code } }),
  invite: (id: string, body: { email?: string; role?: 'MEMBER' | 'READ_ONLY' } = {}) =>
    request<InvitationDto & { link: string }>(`/households/${id}/invitations`, { method: 'POST', body }),
  leave: (id: string) => request<void>(`/households/${id}/membership`, { method: 'DELETE' }),
};

export interface AppConfig {
  maintenance: { enabled: boolean; message: string };
  registrationOpen: boolean;
  /** Subscriptions switched on? Off (private app): every plan, trial and payment screen is hidden. */
  billingEnabled: boolean;
  announcement: string;
  support: { email: string };
  legal: { privacyUrl: string; termsUrl: string };
}

export const appApi = {
  config: () => rawRequest<AppConfig>('/app/config'),
};

export interface NotificationDto {
  id: string;
  kind: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  /** In-app path to open when tapped (reminders, billing, budget). */
  data?: { url?: string } | null;
}

export const notificationsApi = {
  list: () => request<NotificationDto[]>('/me/notifications'),
  markAllRead: () => request<{ updated: number }>('/me/notifications/read', { method: 'POST' }),
};

export const billingApi = {
  status: () => rawRequest<{ payments: 'disabled' | 'test' | 'live'; billingEnabled?: boolean }>('/billing/status'),
  plans: (locale: 'el' | 'en') => rawRequest<PublicPlanDto[]>(`/billing/plans?locale=${locale}`),
  checkout: (priceId: string) =>
    request<{ url: string; trialDays: number }>('/billing/checkout', { method: 'POST', body: { priceId, acceptRecurring: true } }),
  portal: (flow?: 'switch_plan') => request<{ url: string }>('/billing/portal', { method: 'POST', body: flow ? { flow } : {} }),
};
