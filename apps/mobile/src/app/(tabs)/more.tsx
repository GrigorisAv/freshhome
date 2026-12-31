import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useSync } from '@/lib/offline';
import { useTranslation } from 'react-i18next';
import { Platform, Share, View } from 'react-native';
import type { SupportedLocale } from '@freshhome/shared';
import { AccessBadge } from '@/components/admin/AccessBadge';
import { Badge } from '@/components/admin/AdminKit';
import { AppText, Avatar, Card, InlineAlert, ListGroup, ListRow, Screen, Segmented } from '@/components/ui';
import { householdApi, meApi, notificationsApi } from '@/lib/api';
import { confirmAction } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { usePwa } from '@/lib/pwa';
import { queryKeys, useActiveHousehold, useBillingEnabled, useMe } from '@/lib/queries';
import { type AppearancePreference, usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

/** "Περισσότερα": account, household, preferences and the tools that are not primary tabs. */
export default function More() {
  const { t, i18n } = useTranslation();
  const { space } = useTheme();
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const setUser = useSession((s) => s.setUser);
  const signOut = useSession((s) => s.signOut);
  const me = useMe();
  const { household } = useActiveHousehold();
  const billingEnabled = useBillingEnabled();
  const appearance = usePreferences((s) => s.appearance);
  const setAppearance = usePreferences((s) => s.setAppearance);
  const setLanguagePref = usePreferences((s) => s.setLanguage);
  const installed = usePwa((s) => s.installed);
  const notifications = useQuery({ queryKey: ['notifications'], queryFn: notificationsApi.list });
  const unread = notifications.data?.filter((n) => !n.readAt).length ?? 0;

  const updateLocale = useMutation({
    mutationFn: (locale: SupportedLocale) => meApi.update({ locale }),
    onSuccess: (u) => setUser(u),
  });
  const exportData = useMutation({
    mutationFn: meApi.export,
    onSuccess: (data) => void Share.share({ title: t('profile.exportData'), message: JSON.stringify(data, null, 2) }),
  });
  const deleteAccount = useMutation({
    mutationFn: meApi.remove,
    onSuccess: async () => {
      haptic.success();
      qc.clear();
      await signOut();
    },
  });
  const leave = useMutation({
    mutationFn: (id: string) => householdApi.leave(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.me }),
  });

  // Unsynced offline changes would be lost on sign-out: say so first.
  const confirmSignOut = async () => {
    const pending = useSync.getState().pending;
    if (pending > 0) {
      const ok = await confirmAction({ title: t('offline.signOutPendingTitle'), message: t('offline.signOutPendingBody', { count: pending }), confirm: t('offline.signOutAnyway'), cancel: t('offline.cancel'), destructive: true });
      if (!ok) return;
    }
    await signOut();
    qc.clear();
  };

  const changeLanguage = (l: SupportedLocale) => {
    setLanguagePref(l);
    // Server-side locale drives e-mails and notification language.
    updateLocale.mutate(l);
  };

  const confirmDelete = async () => {
    const ok = await confirmAction({ title: t('profile.deleteConfirmTitle'), message: t('profile.deleteConfirmBody'), confirm: t('profile.deleteConfirmAction'), cancel: t('common.cancel'), destructive: true });
    if (ok) deleteAccount.mutate();
  };

  const confirmLeave = () => {
    if (!household) return;
    const last = household.members.length === 1;
    void confirmAction({
      title: t('profile.leaveConfirmTitle', { name: household.name }),
      message: last ? t('profile.leaveConfirmLastBody') : t('profile.leaveConfirmBody'),
      confirm: t('profile.leaveHousehold'),
      cancel: t('common.cancel'),
      destructive: true,
    }).then((ok) => ok && leave.mutate(household.id));
  };

  const mutationError = exportData.error ?? deleteAccount.error ?? leave.error ?? updateLocale.error;
  const version = Constants.expoConfig?.version ?? '0.0.0';

  return (
    <Screen title={t('more.title')} tabBarInset>
      {user ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar name={user.displayName} size={52} />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="title3">{user.displayName}</AppText>
              <AppText variant="subhead" tone="secondary" numberOfLines={1}>
                {user.email}
              </AppText>
              {me.data ? <AccessBadge e={me.data.entitlement} /> : null}
            </View>
          </View>
        </Card>
      ) : null}

      {mutationError ? <InlineAlert message={errorMessage(t, mutationError)} /> : null}

      <ListGroup>
        <ListRow
          icon="bell"
          title={t('more.notifications')}
          right={unread > 0 ? <Badge label={t('more.unread', { count: unread })} tone="accent" /> : undefined}
          chevron
          onPress={() => router.push('/notifications')}
        />
        <ListRow icon="settings" iconTone="neutral" title={t('reminders.rowTitle')} onPress={() => router.push('/notification-settings' as never)} />
      </ListGroup>

      {household ? (
        <ListGroup title={`${t('more.household')} · ${household.name}`}>
          <ListRow icon="group" title={t('admin.family.title')} value={`${household.seatsUsed}/${household.memberLimit}`} onPress={() => router.push('/family')} />
          <ListRow icon="clock" iconTone="neutral" title={t('profile.timezone')} value={household.timezone} />
        </ListGroup>
      ) : null}

      <ListGroup title={t('more.tools')}>
        <ListRow icon="inventory" title={t('pantry.title')} onPress={() => router.push('/pantry' as never)} />
        <ListRow icon="barcode" title={t('nutrition.scanTitle')} onPress={() => router.push('/scan' as never)} />
      </ListGroup>

      <ListGroup title={t('profile.preferencesSection')}>
        <View style={{ padding: space.lg, gap: space.sm }}>
          <AppText variant="subhead" tone="secondary">
            {t('profile.language')}
          </AppText>
          <Segmented<SupportedLocale>
            accessibilityLabel={t('profile.language')}
            value={i18n.language === 'en' ? 'en' : 'el'}
            onChange={changeLanguage}
            options={[
              { value: 'el', label: t('languages.el') },
              { value: 'en', label: t('languages.en') },
            ]}
          />
        </View>
        <View style={{ padding: space.lg, gap: space.sm }}>
          <AppText variant="subhead" tone="secondary">
            {t('profile.appearance')}
          </AppText>
          <Segmented<AppearancePreference>
            accessibilityLabel={t('profile.appearance')}
            value={appearance}
            onChange={setAppearance}
            options={[
              { value: 'system', label: t('profile.appearanceSystem') },
              { value: 'light', label: t('profile.appearanceLight') },
              { value: 'dark', label: t('profile.appearanceDark') },
            ]}
          />
        </View>
      </ListGroup>

      <ListGroup title={t('legal.section')}>
        <ListRow icon="list" iconTone="neutral" title={t('legal.terms')} onPress={() => router.push('/legal/terms' as never)} />
        <ListRow icon="shield" iconTone="info" title={t('legal.privacy')} onPress={() => router.push('/legal/privacy' as never)} />
        <ListRow icon="box" iconTone="neutral" title={t('legal.storage')} onPress={() => router.push('/legal/storage' as never)} />
      </ListGroup>

      <ListGroup title={t('more.account')} footer={t('profile.version', { version })}>
        {user && user.platformRole !== 'USER' ? <ListRow icon="shield" iconTone="info" title={t('admin.open')} onPress={() => router.push('/admin' as never)} /> : null}
        {billingEnabled ? <ListRow icon="card" title={t('profile.subscription')} onPress={() => router.push('/billing')} /> : null}
        <ListRow icon="key" title={t('profile.security')} onPress={() => router.push('/security')} />
        {Platform.OS === 'web' && !installed ? <ListRow icon="install" title={t('profile.installApp')} onPress={() => router.push('/install')} /> : null}
        <ListRow icon="download" iconTone="info" title={t('profile.exportData')} onPress={() => exportData.mutate()} />
        {household ? <ListRow icon="door" iconTone="neutral" title={t('profile.leaveHousehold')} onPress={confirmLeave} /> : null}
        <ListRow icon="logout" iconTone="neutral" title={t('profile.signOut')} onPress={() => void confirmSignOut()} />
        <ListRow icon="trash" title={t('profile.deleteAccount')} destructive onPress={() => void confirmDelete()} />
      </ListGroup>
    </Screen>
  );
}
