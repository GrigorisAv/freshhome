import type { DowngradePreviewDto } from '@freshhome/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Switch, View } from 'react-native';
import { AppText, Avatar, Button, Card, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { billingApi, request } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

function Bullet({ icon, tone, children }: { icon: 'check' | 'alert' | 'clock'; tone: 'accent' | 'warning' | 'neutral'; children: string }) {
  const { colors, space } = useTheme();
  const color = tone === 'accent' ? colors.accentStrong : tone === 'warning' ? colors.warning : colors.textSecondary;
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <Icon name={icon} size={18} color={color} />
      <AppText variant="subhead" style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

/**
 * Guided Family → Personal switch. Shows, before anything changes, who loses access
 * (paused, not removed), what is kept, and that switching back restores everything.
 * The plan itself is changed in Stripe, which shows the timing and any proration.
 */
export default function Downgrade() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const { household } = useActiveHousehold();
  const [understood, setUnderstood] = useState(false);
  const q = useQuery({
    queryKey: ['downgrade-preview', household?.id],
    queryFn: () => request<DowngradePreviewDto>(`/billing/downgrade-preview?householdId=${household!.id}`),
    enabled: !!household,
  });
  const portal = useMutation({
    mutationFn: () => billingApi.portal('switch_plan'),
    onSuccess: async ({ url }) => {
      if (Platform.OS === 'web') window.location.assign(url);
      else await WebBrowser.openBrowserAsync(url);
    },
  });

  if (!q.data) return <Screen title={t('downgrade.title')}>{q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={320} />}</Screen>;
  const p = q.data;
  if (p.currentTier !== 'FAMILY') {
    return (
      <Screen title={t('downgrade.title')}>
        <InlineAlert tone="info" message={t('downgrade.notFamily')} />
        <Button title={t('common.done')} variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }
  const when = p.periodEnd ? new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'long' }).format(new Date(p.periodEnd)) : null;

  return (
    <Screen title={t('downgrade.title')} subtitle={household?.name}>
      <Card>
        <View style={{ gap: space.md }}>
          <AppText variant="headline" accessibilityRole="header">
            {t('downgrade.changes')}
          </AppText>
          <Bullet icon="alert" tone="warning">
            {t('downgrade.onlyYou', { count: p.targetMemberLimit })}
          </Bullet>
          {p.affectedMembers.length ? (
            <>
              <Bullet icon="alert" tone="warning">
                {t('downgrade.membersPaused', { count: p.affectedMembers.length })}
              </Bullet>
              <View style={{ gap: space.sm, paddingLeft: space.xl }}>
                {p.affectedMembers.map((m, i) => (
                  <View key={m.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <Avatar name={m.displayName} index={i + 1} />
                    <AppText variant="subhead">{m.displayName}</AppText>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Bullet icon="check" tone="accent">
              {t('downgrade.noMembers')}
            </Bullet>
          )}
          {p.pendingInvitations ? (
            <Bullet icon="alert" tone="warning">
              {t('downgrade.invitesCancelled', { count: p.pendingInvitations })}
            </Bullet>
          ) : null}
        </View>
      </Card>

      <Card>
        <View style={{ gap: space.md }}>
          <AppText variant="headline" accessibilityRole="header">
            {t('downgrade.kept')}
          </AppText>
          <Bullet icon="check" tone="accent">
            {t('downgrade.keptData')}
          </Bullet>
          {p.affectedMembers.length ? (
            <>
              <Bullet icon="check" tone="accent">
                {t('downgrade.keptAccounts')}
              </Bullet>
              <Bullet icon="check" tone="accent">
                {t('downgrade.membersTold')}
              </Bullet>
              <Bullet icon="check" tone="accent">
                {t('downgrade.reversible')}
              </Bullet>
            </>
          ) : null}
        </View>
      </Card>

      <Card tone="muted">
        <View style={{ gap: space.sm }}>
          <AppText variant="headline" accessibilityRole="header">
            {t('downgrade.whenTitle')}
          </AppText>
          <AppText variant="subhead">{when ? t('downgrade.whenStripeDate', { date: when }) : t('downgrade.whenStripe')}</AppText>
        </View>
      </Card>

      {p.how === 'STRIPE_PORTAL' ? (
        <>
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
            <Switch accessibilityLabel={t('downgrade.understood')} value={understood} onValueChange={setUnderstood} trackColor={{ true: colors.accent, false: colors.surfaceMuted }} thumbColor={colors.surface} />
            <AppText variant="subhead" style={{ flex: 1 }}>
              {t('downgrade.understood')}
            </AppText>
          </View>
          {portal.error ? <InlineAlert message={errorMessage(t, portal.error)} /> : null}
          <Button title={t('downgrade.continue')} icon="card" disabled={!understood} loading={portal.isPending} onPress={() => portal.mutate()} />
        </>
      ) : (
        <InlineAlert tone="info" message={p.how === 'ADMIN' ? t('downgrade.howAdmin') : t('downgrade.howNone')} />
      )}
      <Button title={t('downgrade.keepFamily')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/billing'))} />
    </Screen>
  );
}
