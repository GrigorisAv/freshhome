import { router } from 'expo-router';
/**
 * PWA runtime (web only): service-worker registration, update detection with a
 * user-controlled reload, install prompts, and platform detection.
 * iOS and Android differ: Android/desktop Chromium fire `beforeinstallprompt`;
 * iOS Safari never does — users add the app via Share → Add to Home Screen.
 */
import { Platform } from 'react-native';
import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  updateAvailable: boolean;
  canPromptInstall: boolean;
  installed: boolean;
}

export const usePwa = create<PwaState>(() => ({ updateAvailable: false, canPromptInstall: false, installed: false }));

const isWeb = Platform.OS === 'web';
let registration: ServiceWorkerRegistration | null = null;
let deferredPrompt: BeforeInstallPromptEvent | null = null;

export type WebPlatform = 'ios-safari' | 'ios-other' | 'android' | 'desktop-chromium' | 'mac-safari' | 'firefox' | 'other' | 'native';

export function detectPlatform(): WebPlatform {
  if (!isWeb || typeof navigator === 'undefined') return 'native';
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac with touch.
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return /CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios-other' : 'ios-safari';
  if (/Android/.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'mac-safari';
  if (/Chrome\/|Edg\//.test(ua)) return 'desktop-chromium';
  return 'other';
}

export function isStandalone(): boolean {
  if (!isWeb || typeof window === 'undefined') return Platform.OS !== 'web';
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function markWaiting(reg: ServiceWorkerRegistration) {
  if (reg.waiting && navigator.serviceWorker.controller) usePwa.setState({ updateAvailable: true });
}

export function initPwa(): void {
  if (!isWeb || typeof window === 'undefined') return;
  usePwa.setState({ installed: isStandalone() });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own, well-timed install UI
    deferredPrompt = e as BeforeInstallPromptEvent;
    usePwa.setState({ canPromptInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    usePwa.setState({ canPromptInstall: false, installed: true });
  });

  // Dev server has no sw.js; only register on production builds over HTTPS (or localhost).
  if (__DEV__ || !('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;

  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      registration = reg;
      markWaiting(reg);
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed') markWaiting(reg);
        });
      });
      // Check for new deploys when the app comes back to the foreground, and every 30 minutes.
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update());
      setInterval(() => void reg.update(), 30 * 60_000);
    })
    .catch(() => undefined);

  // A tapped push notification asks an open window to go to its screen.
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { type?: string; url?: string } | null;
    if (d?.type === 'NAVIGATE' && typeof d.url === 'string' && d.url.startsWith('/')) router.push(d.url as never);
  });

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
}

/** Activates the waiting version. Called only when the user taps "Update". */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
  else window.location.reload();
}

export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  usePwa.setState({ canPromptInstall: false });
  return choice.outcome === 'accepted';
}

/** Logout hygiene: drop runtime caches (API data is never cached by the service worker). */
export async function clearPwaCaches(): Promise<void> {
  if (!isWeb || typeof caches === 'undefined') return;
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith('fh-runtime')).map((k) => caches.delete(k)));
}
