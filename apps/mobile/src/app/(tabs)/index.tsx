import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { appApi } from '@/lib/api';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { usePwa } from '@/lib/pwa';
import { AppText, Avatar, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { formatCurrency, hourIn } from '@/lib/format';
import { QuickAddFab } from '@/components/lists/QuickAddFab';
import { ExpiringCard } from '@/components/pantry/ExpiringCard';
import { useList, useLists } from '@/lib/lists';
import { useActiveHousehold, useMe } from '@/lib/queries';
import { overlineCase } from '@/lib/text';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

export default function Home() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const user = useSession((s) => s.user);
  const me = useMe();
  const { household, isLoading } = useActiveHousehold();
  const lists = useLists(household?.id);
  const mainList = lists.data?.find((l) => l.isDefault) ?? lists.data?.[0];
  const mainDetail = useList(mainList?.id);
  const nextItems = (mainDetail.data?.items ?? []).filter((i) => i.state === 'PENDING').slice(0, 4);
  const installed = usePwa((s) => s.installed);
  const [installDismissed, setInstallDismissed] = useState(false);
  const config = useQuery({ queryKey: ['app-config'], queryFn: appApi.config, staleTime: 5 * 60_000 });
  const tz = household?.timezone ?? 'Europe/Athens';

  const hour = hourIn(tz);
  const firstName = (user?.displayName ?? '').split(' ')[0] ?? '';
  const greeting =
    hour >= 5 && hour < 12
      ? t('home.greeting.morning', { name: firstName })
      : hour >= 12 && hour < 21
        ? t('home.greeting.afternoon', { name: firstName })
        : t('home.greeting.night', { name: firstName });
  const today = new Intl.DateTimeFormat(intlLocale(), { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  return (
    <View style={{ flex: 1 }}>
    <Screen
      tabBarInset
      fabInset={household?.role !== 'READ_ONLY'}
      title={greeting}
      headerTop={
        <AppText variant="overline" tone="secondary" accessibilityLabel={today}>
          {overlineCase(today)}
        </AppText>
      }
      refreshing={me.isRefetching}
      onRefresh={() => void me.refetch()}
    >
      {config.data?.announcement ? <InlineAlert tone="info" message={config.data.announcement} /> : null}
      {Platform.OS === 'web' && !installed && !installDismissed ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Icon name="install" size={22} color={colors.brand} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="subheadStrong">{t('more.installTitle')}</AppText>
              <AppText variant="footnote" tone="secondary">
                {t('more.installBody')}
              </AppText>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button title={t('pwa.cardAction')} size="md" fullWidth={false} onPress={() => router.push('/install')} />
            <Button title={t('pwa.later')} size="md" variant="ghost" fullWidth={false} onPress={() => setInstallDismissed(true)} />
          </View>
        </Card>
      ) : null}
      {isLoading || !household ? (
        <Card>
          <View style={{ gap: space.md }}>
            <Skeleton width="50%" height={20} />
            <Skeleton width="30%" height={14} />
          </View>
        </Card>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${household.name}, ${t('home.householdMembers', { count: household.members.length })}`}
          onPress={() => router.navigate('/more')}
        >
          {({ pressed }) => (
            <Card style={{ opacity: pressed ? 0.85 : 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="headline">{household.name}</AppText>
                  <AppText variant="footnote" tone="secondary">
                    {t('home.householdMembers', { count: household.members.length })}
                  </AppText>
                </View>
                <View style={{ flexDirection: 'row' }}>
                  {household.members.slice(0, 4).map((m, i) => (
                    <View key={m.userId} style={{ marginLeft: i === 0 ? 0 : -10 }}>
                      <Avatar name={m.displayName} index={i} />
                    </View>
                  ))}
                </View>
                <Icon name="chevronRight" size={14} color={colors.textTertiary} weight="semibold" />
              </View>
            </Card>
          )}
        </Pressable>
      )}

      {household && household.members.length === 1 && household.role === 'OWNER' && household.memberLimit > 1 ? (
        <Card tone="accent">
          <View style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
              <Icon name="personAdd" size={22} color={colors.accentStrong} />
              <AppText variant="headline" style={{ flex: 1 }}>
                {t('home.aloneTitle')}
              </AppText>
            </View>
            <AppText variant="subhead" tone="secondary">
              {t('home.aloneBody')}
            </AppText>
            <Button title={t('home.aloneAction')} size="md" fullWidth={false} onPress={() => router.push('/family')} />
          </View>
        </Card>
      ) : null}

      {mainList ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('lists.homeCardTitle')}: ${mainList.name}`} onPress={() => router.push(`/list/${mainList.id}` as never)}>
          {({ pressed }) => (
            <Card style={{ opacity: pressed ? 0.9 : 1 }}>
              <View style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Icon name="cart" size={20} color={colors.brand} />
                  <AppText variant="headline" style={{ flex: 1 }}>
                    {t('lists.homeCardTitle')}
                  </AppText>
                  <AppText variant="footnote" tone="secondary">
                    {t('lists.progress', { done: mainList.purchased, total: mainList.pending + mainList.purchased })}
                  </AppText>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.accentSoft, overflow: 'hidden' }}>
                  <View style={{ width: `${mainList.pending + mainList.purchased ? (mainList.purchased / (mainList.pending + mainList.purchased)) * 100 : 0}%`, height: '100%', backgroundColor: colors.accent }} />
                </View>
                {nextItems.length ? (
                  <View style={{ gap: 6 }}>
                    {nextItems.map((i) => (
                      <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.brand }} />
                        <AppText variant="subhead" numberOfLines={1} style={{ flex: 1 }}>
                          {i.name}
                        </AppText>
                      </View>
                    ))}
                    {mainList.pending > nextItems.length ? (
                      <AppText variant="footnote" tone="secondary">
                        +{mainList.pending - nextItems.length}
                      </AppText>
                    ) : null}
                  </View>
                ) : (
                  <AppText variant="subhead" tone="secondary">
                    {mainList.pending + mainList.purchased ? t('lists.allDone') : t('lists.homeCardEmpty')}
                  </AppText>
                )}
                {mainList.estimatedTotalCents ? (
                  <AppText variant="footnote" tone="secondary">
                    {t('lists.estimatedTotal')} ≈ {formatCurrency(mainList.estimatedTotalCents, 'EUR')}
                  </AppText>
                ) : null}
              </View>
            </Card>
          )}
        </Pressable>
      ) : null}

      {household ? <ExpiringCard householdId={household.id} /> : null}
    </Screen>
    {household?.role !== 'READ_ONLY' ? <QuickAddFab listId={mainList?.id} /> : null}
    </View>
  );
}
