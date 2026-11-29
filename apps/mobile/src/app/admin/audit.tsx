import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Badge, Chip, Pager } from '@/components/admin/AdminKit';
import { AppText, Card, EmptyState, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export default function AdminAudit() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const { user } = useLocalSearchParams<{ user?: string }>();
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'audit', page, user], queryFn: () => adminApi.audit(page, user), placeholderData: keepPreviousData });

  return (
    <Screen wide title={t('admin.nav.audit')}>
      {user ? (
        <View style={{ flexDirection: 'row' }}>
          <Chip label={`✕ ${t('admin.audit.target', { id: user.slice(0, 8) })}`} selected onPress={() => router.replace('/admin/audit' as never)} />
        </View>
      ) : null}
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={300} /> : null}
      {q.data?.items.length === 0 ? (
        <Card>
          <EmptyState icon="shield" title={t('admin.audit.empty')} body="" />
        </Card>
      ) : null}
      {q.data && q.data.items.length > 0 ? (
        <Card padded={false}>
          {q.data.items.map((e, i) => (
            <View key={e.id} style={{ padding: space.md, gap: 4, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <Badge label={e.action} tone={/SUSPEND|REVOK|DELETE/.test(e.action) ? 'warning' : 'info'} />
                <AppText variant="caption" tone="tertiary">
                  {fmtTime(e.createdAt)}
                </AppText>
              </View>
              <AppText variant="footnote" tone="secondary">
                {t('admin.audit.by', { actor: e.actorId ? e.actorId.slice(0, 8) : t('admin.audit.system') })}
                {e.targetUserId ? ` · ${t('admin.audit.target', { id: e.targetUserId.slice(0, 8) })}` : ''}
              </AppText>
              {e.details ? (
                <AppText variant="caption" tone="secondary" selectable style={{ fontFamily: 'monospace' }} numberOfLines={4}>
                  {JSON.stringify(e.details)}
                </AppText>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
      {q.data ? <Pager page={page} pageSize={q.data.pageSize} total={q.data.total} onChange={setPage} /> : null}
    </Screen>
  );
}
