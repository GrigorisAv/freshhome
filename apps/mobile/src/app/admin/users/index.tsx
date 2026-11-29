import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { AccessBadge } from '@/components/admin/AccessBadge';
import { Badge, Chip, fmtDate, Pager } from '@/components/admin/AdminKit';
import { AppText, Avatar, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';

const FILTERS = ['all', 'SUBSCRIBED', 'TRIALING', 'COMPLIMENTARY', 'SUSPENDED'] as const;
type Filter = (typeof FILTERS)[number];

export default function AdminUsers() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const q = useQuery({
    queryKey: ['admin', 'users', debounced, filter, page],
    queryFn: () =>
      adminApi.users({
        search: debounced || undefined,
        status: filter === 'SUSPENDED' ? 'SUSPENDED' : undefined,
        access: filter !== 'all' && filter !== 'SUSPENDED' ? filter : undefined,
        page,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <Screen wide title={t('admin.nav.users')} keyboard>
      <TextField label={t('admin.users.search')} value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {FILTERS.map((f) => (
          <Chip
            key={f}
            label={t(`admin.users.filters.${f}`)}
            selected={filter === f}
            onPress={() => {
              setFilter(f);
              setPage(1);
            }}
          />
        ))}
      </ScrollView>
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={240} /> : null}
      {q.data && q.data.items.length === 0 ? (
        <Card>
          <EmptyState icon="group" title={t('admin.users.empty')} body={debounced} />
        </Card>
      ) : null}
      {q.data && q.data.items.length > 0 ? (
        <Card padded={false}>
          {q.data.items.map((u, i) => (
            <Pressable
              key={u.id}
              accessibilityRole="button"
              accessibilityLabel={`${u.displayName}, ${u.email}`}
              onPress={() => router.push(`/admin/users/${u.id}` as never)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                padding: space.md,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: colors.hairline,
                backgroundColor: pressed ? colors.surfacePressed : 'transparent',
              })}
            >
              <Avatar name={u.displayName} index={i} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                  <AppText variant="subheadStrong">{u.displayName}</AppText>
                  {u.platformRole !== 'USER' ? <Badge label={t(`admin.role.${u.platformRole}`)} tone="info" icon="shield" /> : null}
                  {u.status === 'SUSPENDED' ? <Badge label={t('admin.status.SUSPENDED')} tone="danger" icon="alert" /> : null}
                  {!u.emailVerified ? <Badge label={t('admin.users.unverified')} tone="warning" /> : null}
                </View>
                <AppText variant="footnote" tone="secondary" numberOfLines={1}>
                  {u.email}
                </AppText>
                <AppText variant="caption" tone="tertiary">
                  {t('admin.users.joined', { date: fmtDate(u.createdAt) })} · {t('admin.users.lastLogin', { date: u.lastLoginAt ? fmtDate(u.lastLoginAt) : t('admin.users.never') })}
                </AppText>
              </View>
              <AccessBadge e={u.entitlement} />
              <Icon name="chevronRight" size={14} color={colors.textTertiary} />
            </Pressable>
          ))}
        </Card>
      ) : null}
      {q.data ? <Pager page={page} pageSize={q.data.pageSize} total={q.data.total} onChange={setPage} /> : null}
    </Screen>
  );
}
