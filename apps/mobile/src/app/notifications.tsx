import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { notificationsApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

/** In-app notification inbox (server-side, so it is the same on every device). */
export default function Notifications() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const tz = useSession((s) => s.user?.timezone ?? 'Europe/Athens');
  const q = useQuery({ queryKey: ['notifications'], queryFn: notificationsApi.list });
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unread = q.data?.some((n) => !n.readAt) ?? false;
  const when = (iso: string) =>
    new Intl.DateTimeFormat(intlLocale(), { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

  return (
    <Screen title={t('more.notifications')} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={160} /> : null}
      {q.data && q.data.length === 0 ? (
        <Card>
          <EmptyState icon="bell" title={t('more.notificationsEmpty')} body={t('more.notificationsEmptyBody')} />
        </Card>
      ) : null}
      {q.data && q.data.length > 0 ? (
        <Card padded={false}>
          {q.data.map((n, i) => (
            <Pressable
              key={n.id}
              accessibilityRole={n.data?.url ? 'button' : undefined}
              disabled={!n.data?.url}
              onPress={() => n.data?.url && router.push(n.data.url as never)}
              style={({ pressed }) => ({ flexDirection: 'row', gap: space.md, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: n.readAt ? 'transparent' : colors.brand }} accessibilityElementsHidden />
              <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${n.readAt ? '' : `${t('more.unread', { count: 1 })}. `}${n.title}. ${n.body}`}>
                <AppText variant={n.readAt ? 'subhead' : 'subheadStrong'}>{n.title}</AppText>
                <AppText variant="footnote" tone="secondary">
                  {n.body}
                </AppText>
                <AppText variant="caption" tone="tertiary">
                  {when(n.createdAt)}
                </AppText>
              </View>
              {n.kind === 'PAYMENT_FAILED' || n.kind === 'BUDGET_80' || n.kind === 'BUDGET_100' ? <Icon name="alert" size={18} color={n.kind === 'BUDGET_100' ? colors.danger : colors.warning} /> : n.data?.url ? <Icon name="chevronRight" size={14} color={colors.textTertiary} /> : null}
            </Pressable>
          ))}
        </Card>
      ) : null}
      {unread ? <Button title={t('more.markAllRead')} variant="secondary" onPress={() => markAll.mutate()} loading={markAll.isPending} /> : null}
      <Button title={t('reminders.rowTitle')} icon="settings" variant="ghost" onPress={() => router.push('/notification-settings' as never)} />
      <Button title={t('common.done')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/more'))} />
    </Screen>
  );
}
