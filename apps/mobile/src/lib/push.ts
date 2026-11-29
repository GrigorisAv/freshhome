import type { NotificationSettingsDto, NotificationSettingsInput } from '@freshhome/shared';
import { Platform } from 'react-native';
import { request } from './api';
import { isStandalone } from './pwa';

export const notificationSettingsApi = {
  get: (householdId: string) => request<NotificationSettingsDto>(`/me/notification-settings?householdId=${householdId}`),
  save: (body: NotificationSettingsInput) => request<NotificationSettingsDto>('/me/notification-settings', { method: 'PUT', body }),
  test: () => request<{ sent: number; pushConfigured: boolean }>('/me/push-subscriptions/test', { method: 'POST' }),
};

/**
 * Why push can or can't be turned on in this browser:
 *  unsupported      – no Push API (older browsers, in-app browsers)
 *  ios-needs-install – iPhone/iPad: Web Push only works from the Home Screen app (iOS 16.4+)
 *  denied           – the user blocked notifications for this site (only browser settings can undo it)
 *  available / enabled
 */
export type PushState = 'unsupported' | 'ios-needs-install' | 'denied' | 'available' | 'enabled';

const isIos = () => typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function supported(): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!supported()) return null;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
  return reg ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'ios-needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'enabled' : 'available';
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Asks the browser for permission (only from a user tap) and registers this device. */
export async function enablePush(publicKey: string): Promise<PushState> {
  const reg = await registration();
  if (!reg) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'available';
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource }));
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await request('/me/push-subscriptions', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys } });
  return 'enabled';
}

/** Turns push off for this device only (server record and browser subscription). */
export async function disablePushOnThisDevice(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await request(`/me/push-subscriptions?endpoint=${encodeURIComponent(sub.endpoint)}`, { method: 'DELETE' }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}
