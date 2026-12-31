import type { EntitlementDto, PendingInvitationDto } from '@freshhome/shared';
import { request } from './api';

export type Tier = 'PERSONAL' | 'FAMILY';

export interface AdminOverview {
  generatedAt: string;
  paymentsMode: 'disabled' | 'test' | 'live';
  users: { total: number; familyMembers: number; complimentary: number };
  subscriptions: { active: number; trialing: number; pastDue: number; canceled: number; expired: number; personal: number; family: number };
  failedPayments30d: number;
  trialConversionRate: number | null;
  churn30d: number | null;
  recurring: { mrrCents: number; arrCents: number; note: string };
  collected: { last30dCents: number; allTimeCents: number; note: string };
}

export interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  status: 'ACTIVE' | 'SUSPENDED';
  platformRole: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  isProtected: boolean;
  emailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  households: number;
  entitlement: EntitlementDto;
}

export interface AdminUserDetail extends Omit<AdminUserRow, 'households'> {
  households: Array<{ id: string; name: string; role: string }>;
  grants: Array<{ id: string; tier: Tier; startsAt: string; expiresAt: string | null; revokedAt: string | null; note: string | null }>;
  subscriptions: Array<{ id: string; plan: string; interval: string | null; status: string; trialEnd: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; stripeSubscriptionId: string; stripeUrl: string }>;
  stripeCustomerUrl: string | null;
}

export interface Paged<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export interface AdminHouseholdRow {
  id: string;
  name: string;
  owner: { id: string; email: string; displayName: string } | null;
  memberCount: number;
  pendingInvitations: number;
  plan: Tier | null;
  access: string;
  source: string;
  createdAt: string;
}

export interface AdminPlan {
  id: string;
  code: string;
  tier: Tier;
  nameEl: string;
  nameEn: string;
  isPublic: boolean;
  isActive: boolean;
  memberLimit: number;
  _count: { subscriptions: number };
  prices: Array<{ id: string; interval: 'MONTH' | 'YEAR'; version: number; amountCents: number; currency: string; trialDays: number; stripePriceId: string | null; isActive: boolean }>;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  action: string;
  targetUserId: string | null;
  targetHouseholdId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminFinance {
  mode: 'disabled' | 'test' | 'live';
  dashboardUrl: string;
  note: string;
  stripe: {
    configured: boolean;
    error?: string;
    payoutsEnabled?: boolean;
    chargesEnabled?: boolean;
    available?: Array<{ amountCents: number; currency: string }>;
    pending?: Array<{ amountCents: number; currency: string }>;
    payoutAccount?: { bankName: string | null; last4: string | null; currency: string | null; country: string | null; status: string | null } | null;
    latestPayouts?: Array<{ id: string; amountCents: number; currency: string; status: string; arrivalDate: string; failureMessage: string | null }>;
  };
  local: {
    byStatus: Array<{ status: string; count: number; grossCents: number; refundedCents: number; taxCents: number }>;
    monthly: Array<{ month: string; grossCents: number; refundedCents: number }>;
    payouts: Array<{ id: string; amountCents: number; currency: string; status: string; arrivalDate: string | null; failureMessage: string | null }>;
  };
}

const qs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

export interface PriceImportRow {
  id: string;
  source: string;
  attribution: string;
  fileName: string | null;
  rows: number;
  products: number;
  quotes: number;
  skipped: number;
  latestOn: string | null;
  createdAt: string;
}
export interface PriceStatus {
  chains: number;
  products: number;
  quotes: number;
  pricesAsOf: string | null;
  imports: PriceImportRow[];
}
export interface PriceImportResult {
  rows: number;
  products: number;
  quotes: number;
  chains: number;
  skipped: number;
  problems: string[];
  latestOn: string | null;
  columns: Record<string, string>;
}

export const adminApi = {
  overview: () => request<AdminOverview>('/admin/overview'),
  priceStatus: () => request<PriceStatus>('/admin/price-import'),
  importPrices: (csv: string, q: { source: string; attribution: string; fileName: string }) =>
    request<PriceImportResult>(`/admin/price-import?${qs(q)}`, { method: 'POST', rawBody: csv, contentType: 'text/csv', timeoutMs: 180_000 }),
  users: (q: { search?: string; status?: string; access?: string; page: number; pageSize?: number }) =>
    request<Paged<AdminUserRow>>(`/admin/users?${qs({ ...q, pageSize: q.pageSize ?? 25 })}`),
  user: (id: string) => request<AdminUserDetail>(`/admin/users/${id}`),
  setStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) =>
    request(`/admin/users/${id}/status`, { method: 'POST', body: { status, reason } }),
  resendActivation: (id: string) => request<{ emailed: boolean }>(`/admin/users/${id}/resend-activation`, { method: 'POST' }),
  createComplimentary: (body: { fullName: string; email: string; tier: Tier; expiresAt: string | null; note?: string; sendInvite: boolean; locale: 'el' | 'en' }) =>
    request<{ userId: string; emailed: boolean }>('/admin/complimentary-accounts', { method: 'POST', body }),
  grant: (id: string, body: { tier: Tier; expiresAt: string | null; note?: string }) =>
    request<{ grantId: string; stripeSubscriptionsScheduledToCancel: number }>(`/admin/users/${id}/complimentary`, { method: 'POST', body }),
  updateGrant: (grantId: string, body: { tier?: Tier; expiresAt?: string | null }) => request(`/admin/grants/${grantId}`, { method: 'PATCH', body }),
  revokeGrant: (grantId: string) => request(`/admin/grants/${grantId}/revoke`, { method: 'POST' }),
  households: (q: { page: number; search?: string }) => request<Paged<AdminHouseholdRow>>(`/admin/households?${qs({ ...q, pageSize: 25 })}`),
  plans: () => request<AdminPlan[]>('/admin/plans'),
  updatePlan: (id: string, body: { isActive?: boolean; isPublic?: boolean }) => request(`/admin/plans/${id}`, { method: 'PATCH', body }),
  createPrice: (body: { planId: string; interval: 'MONTH' | 'YEAR'; amountCents: number; trialDays: number; stripePriceId?: string | null }) =>
    request('/admin/prices', { method: 'POST', body }),
  updatePrice: (id: string, body: { stripePriceId?: string | null; isActive?: boolean }) => request(`/admin/prices/${id}`, { method: 'PATCH', body }),
  settings: () => request<Record<string, unknown>>('/admin/settings'),
  setSetting: (key: string, value: unknown) => request(`/admin/settings/${key}`, { method: 'PUT', body: { value } }),
  audit: (page: number, targetUserId?: string) => request<Paged<AuditEntry>>(`/admin/audit?${qs({ page, pageSize: 50, targetUserId })}`),
  finance: () => request<AdminFinance>('/admin/finance'),
};

export const familyApi = {
  invitations: (householdId: string) => request<PendingInvitationDto[]>(`/households/${householdId}/invitations`),
  revoke: (householdId: string, invitationId: string) => request(`/households/${householdId}/invitations/${invitationId}`, { method: 'DELETE' }),
  resend: (householdId: string, invitationId: string) => request(`/households/${householdId}/invitations/${invitationId}/resend`, { method: 'POST' }),
  setRole: (householdId: string, userId: string, role: 'MEMBER' | 'READ_ONLY') =>
    request(`/households/${householdId}/members/${userId}`, { method: 'PATCH', body: { role } }),
  remove: (householdId: string, userId: string) => request(`/households/${householdId}/members/${userId}`, { method: 'DELETE' }),
  transfer: (householdId: string, userId: string) => request(`/households/${householdId}/transfer-ownership`, { method: 'POST', body: { userId } }),
};

/** 1284 → "1.284", 12900 → "12,9 χιλ." style compaction via Intl (locale-aware). */
export function compact(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
}

export function pct(v: number | null, locale: string): string {
  return v == null ? '—' : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(v);
}
