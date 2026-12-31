import '@/i18n';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router';
import { Toaster } from '@/components/Toaster';
import { OfflineBanner } from '@/components/OfflineBanner';
import { UpdateBanner } from '@/components/UpdateBanner';
import { initPwa } from '@/lib/pwa';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, EmptyState } from '@/components/ui';
import { deviceLocale, setLanguage } from '@/i18n';
import { ApiError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';
import { useMe } from '@/lib/queries';
import { queryClient } from '@/lib/queryClient';
import { needsTermsAcceptance } from '@/lib/legal';
import { persistCache, restoreCache, startOfflineSync } from '@/lib/offline';
import { useRealtimeSync } from '@/lib/realtime';
import { usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';
import { AppThemeProvider, useTheme } from '@/theme/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);


export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AppThemeProvider>
            <Root />
          </AppThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Root() {
  const theme = useTheme();
  const { t } = useTranslation();
  const status = useSession((s) => s.status);
  const user = useSession((s) => s.user);
  const bootstrap = useSession((s) => s.bootstrap);
  const prefsHydrated = usePreferences((s) => s.hydrated);
  const hydratePrefs = usePreferences((s) => s.hydrate);
  const languagePref = usePreferences((s) => s.language);
  const me = useMe();
  useRealtimeSync();
  const userId = user?.id;
  // Offline: reopen with the last lists/pantry seen, keep that snapshot current, and sync queued changes.
  useEffect(() => {
    if (status !== 'signedIn' || !userId) return;
    restoreCache(userId);
    startOfflineSync();
    return persistCache(userId);
  }, [status, userId]);
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const fontsReady = fontsLoaded || !!fontError; // never block the app on a font failure

  useEffect(() => {
    initPwa();
    void hydratePrefs();
    void bootstrap();
  }, [bootstrap, hydratePrefs]);

  // Language: explicit app setting → account locale → device.
  useEffect(() => {
    setLanguage(languagePref ?? user?.locale ?? deviceLocale());
  }, [languagePref, user?.locale]);

  const signedIn = status === 'signedIn';
  const hasHousehold = (me.data?.households.length ?? 0) > 0;
  const verified = me.data?.user.emailVerified ?? user?.emailVerified ?? false;
  // The server decides access; the client only routes accordingly.
  const hasAccess = (me.data?.entitlement.access ?? 'RESTRICTED') !== 'RESTRICTED';
  const inApp = signedIn && verified && hasAccess;
  const pathname = usePathname();

  // Explicit state-based routing (guards alone fall back to the first unguarded route):
  //   unverified → /verify-pending · restricted (no plan yet / expired) → /billing (which also offers
  //   "join with an invitation"). Deep-link utility pages stay reachable in every state.
  useEffect(() => {
    if (!signedIn) return;
    const always = ['/install', '/reset-password', '/verify-email'];
    if (always.includes(pathname) || pathname.startsWith('/legal')) return;
    if (!verified) {
      if (pathname !== '/verify-pending') router.replace('/verify-pending');
      return;
    }
    // Terms not accepted (never, or an older version): ask before anything else.
    if (me.data && needsTermsAcceptance(me.data.user.termsAcceptedVersion)) {
      router.replace('/legal/accept' as never);
      return;
    }
    if (me.data && !hasAccess && !['/billing', '/join', '/security'].includes(pathname)) router.replace('/billing');
    if (hasAccess && pathname === '/verify-pending') router.replace('/');
  }, [me.data, signedIn, verified, hasAccess, pathname]);
  const ready = fontsReady && prefsHydrated && status !== 'booting' && (!signedIn || me.isFetched || !!me.data);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  const navTheme = useMemo(() => {
    const base = theme.scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: theme.colors.background,
        card: theme.colors.background,
        text: theme.colors.text,
        primary: theme.colors.accent,
        border: theme.colors.hairline,
      },
    };
  }, [theme]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: theme.colors.background }} />;

  if (signedIn && me.error && !me.data) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, justifyContent: 'center', padding: theme.space.lg }}>
        <EmptyState
          icon="offline"
          title={t('common.connectionErrorTitle')}
          body={errorMessage(t, me.error)}
          action={<Button title={t('common.retry')} icon="sync" onPress={() => void me.refetch()} loading={me.isFetching} />}
        />
      </View>
    );
  }

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !verified}>
          <Stack.Screen name="verify-pending" />
        </Stack.Protected>
        <Stack.Protected guard={inApp && !hasHousehold}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={inApp && hasHousehold}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="invite" options={{ presentation: 'modal' }} />
          <Stack.Screen name="family" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="notification-settings" />
          <Stack.Screen name="list/[id]" />
          <Stack.Screen name="prices/[id]" />
          <Stack.Screen name="shop/[id]" options={{ gestureEnabled: false }} />
          <Stack.Screen name="checkout/[id]" />
          <Stack.Screen name="pantry/index" />
          <Stack.Screen name="pantry/add" />
          <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="product/[code]" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && verified && user?.platformRole !== 'USER'}>
          <Stack.Screen name="admin" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && verified}>
          {/* Plan selection / restricted access / subscription management. */}
          <Stack.Screen name="billing" />
          <Stack.Screen name="downgrade" />
          <Stack.Screen name="legal/accept" />
          <Stack.Screen name="security" />
          <Stack.Screen name="join" />
        </Stack.Protected>
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="legal/[doc]" />
        <Stack.Screen name="verify-email" />
        <Stack.Screen name="install" />
      </Stack>
      <UpdateBanner />
      <OfflineBanner />
      <Toaster />
    </ThemeProvider>
  );
}
