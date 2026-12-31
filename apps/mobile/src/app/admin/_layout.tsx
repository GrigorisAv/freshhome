import { useQuery } from '@tanstack/react-query';
import { Redirect, router, Slot, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, useWide } from '@/components/admin/AdminKit';
import { AppText, BrandMark, Button, EmptyState, Icon, type IconName } from '@/components/ui';
import { billingApi } from '@/lib/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

type NavKey = 'overview' | 'users' | 'complimentary' | 'households' | 'prices' | 'plans' | 'finance' | 'audit' | 'settings';
const NAV: Array<{ key: NavKey; href: string; icon: IconName }> = [
  { key: 'overview', href: '/admin', icon: 'home' },
  { key: 'users', href: '/admin/users', icon: 'group' },
  { key: 'complimentary', href: '/admin/complimentary', icon: 'sparkles' },
  { key: 'households', href: '/admin/households', icon: 'homeFill' },
  { key: 'prices', href: '/admin/prices', icon: 'wallet' },
  { key: 'plans', href: '/admin/plans', icon: 'card' },
  { key: 'finance', href: '/admin/finance', icon: 'download' },
  { key: 'audit', href: '/admin/audit', icon: 'shield' },
  { key: 'settings', href: '/admin/settings', icon: 'appearance' },
];

/** Plans and finance only exist when subscriptions are switched on. */
const BILLING_ONLY: NavKey[] = ['plans', 'finance'];

function isActive(pathname: string, href: string) {
  return href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);
}

/**
 * Admin shell. The server enforces access (role + TOTP-verified session); this guard only
 * avoids showing screens that would 404/403. Desktop: fixed sidebar. Mobile: chip row.
 */
export default function AdminLayout() {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const pathname = usePathname();
  const user = useSession((s) => s.user);
  const mfa = useSession((s) => s.mfa);
  const status = useQuery({ queryKey: ['billing-status'], queryFn: billingApi.status });

  if (!user || user.platformRole === 'USER') return <Redirect href="/" />;

  if (!mfa) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', padding: space.xl }}>
        <EmptyState
          icon="key"
          title={t('admin.mfaTitle')}
          body={t('admin.mfaBody')}
          action={
            <View style={{ gap: space.sm }}>
              <Button title={t('admin.mfaAction')} onPress={() => router.push('/security')} />
              <Button title={t('admin.nav.back')} variant="ghost" onPress={() => router.replace('/')} />
            </View>
          }
        />
      </View>
    );
  }

  const billingEnabled = status.data?.billingEnabled === true;
  const nav = NAV.filter((n) => billingEnabled || !BILLING_ONLY.includes(n.key));
  const mode = status.data?.payments ?? 'disabled';
  // A private app has no payments at all, so there is no payment mode to show.
  const modeBadge = billingEnabled ? <Badge label={t(`admin.mode.${mode}`)} tone={mode === 'live' ? 'accent' : mode === 'test' ? 'info' : 'warning'} /> : null;

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.background }}>
        <View
          accessibilityRole="menu"
          style={{ width: 248, backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.hairline, paddingTop: insets.top + space.xl, paddingHorizontal: space.md, gap: space.xs }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, marginBottom: space.md }}>
            <View style={{ width: 32, height: 32, borderRadius: radius.sm, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
              <BrandMark size={21} background={colors.accent} color={colors.onAccent} />
            </View>
            <View>
              <AppText variant="headline">FreshHome</AppText>
              <AppText variant="caption" tone="secondary">
                {t('admin.title')}
              </AppText>
            </View>
          </View>
          <View style={{ paddingHorizontal: space.sm, marginBottom: space.md }}>{modeBadge}</View>
          {nav.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Pressable
                key={n.key}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: active }}
                onPress={() => router.push(n.href as never)}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  minHeight: 40,
                  paddingHorizontal: space.sm,
                  borderRadius: radius.sm,
                  backgroundColor: active ? colors.accentSoft : pressed || hovered ? colors.surfaceMuted : 'transparent',
                })}
              >
                <Icon name={n.icon} size={18} color={active ? colors.accentStrong : colors.textSecondary} />
                <AppText variant={active ? 'subheadStrong' : 'subhead'} style={{ color: active ? colors.accentStrong : colors.text }}>
                  {t(`admin.nav.${n.key}`)}
                </AppText>
              </Pressable>
            );
          })}
          <View style={{ flex: 1 }} />
          <Pressable accessibilityRole="link" onPress={() => router.replace('/')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.sm, marginBottom: insets.bottom + space.lg }}>
            <Icon name="back" size={16} color={colors.textSecondary} />
            <AppText variant="subhead" tone="secondary">
              {t('admin.nav.back')}
            </AppText>
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>
          <Slot />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, gap: space.sm, borderBottomWidth: 1, borderBottomColor: colors.hairline, backgroundColor: colors.surface, paddingBottom: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="link" onPress={() => router.replace('/')} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 }}>
            <Icon name="back" size={16} color={colors.accentStrong} />
            <AppText variant="subhead" tone="accent">
              {t('admin.nav.back')}
            </AppText>
          </Pressable>
          {modeBadge}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {nav.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Pressable
                key={n.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => router.push(n.href as never)}
                style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: active ? colors.accent : colors.surfaceMuted }}
              >
                <AppText variant="subhead" style={{ color: active ? colors.onAccent : colors.text }}>
                  {t(`admin.nav.${n.key}`)}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
    </View>
  );
}
