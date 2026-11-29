import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Badge, fmtDate, Pager } from '@/components/admin/AdminKit';
import { AppText, Card, EmptyState, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';

export default function AdminHouseholds() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const id = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);
  const q = useQuery({ queryKey: ['admin', 'households', debounced, page], queryFn: () => adminApi.households({ page, search: debounced || undefined }), placeholderData: keepPreviousData });

  return (
    <Screen wide title={t('admin.nav.households')} keyboard>
      <TextField label={t('admin.households.search')} value={search} onChangeText={setSearch} />
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={200} /> : null}
      {q.data?.items.length === 0 ? (
        <Card>
          <EmptyState icon="homeFill" title={t('admin.households.empty')} body={debounced} />
        </Card>
      ) : null}
      {q.data && q.data.items.length > 0 ? (
        <Card padded={false}>
          {q.data.items.map((h, i) => (
            <Pressable
              key={h.id}
              accessibilityRole="button"
              disabled={!h.owner}
              onPress={() => h.owner && router.push(`/admin/users/${h.owner.id}` as never)}
              style={({ pressed }) => ({ padding: space.md, gap: 4, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <AppText variant="subheadStrong" style={{ flex: 1 }}>
                  {h.name}
                </AppText>
                <Badge label={h.plan ? `${t(`admin.source.${h.source as 'NONE'}`)} · ${t(`admin.tier.${h.plan}`)}` : t('admin.households.noPlan')} tone={h.access === 'FULL' ? 'accent' : h.access === 'GRACE' ? 'warning' : 'neutral'} />
              </View>
              <AppText variant="footnote" tone="secondary">
                {h.owner ? t('admin.households.owner', { name: `${h.owner.displayName} (${h.owner.email})` }) : '—'}
              </AppText>
              <AppText variant="caption" tone="tertiary">
                {t('admin.households.members', { count: h.memberCount })}
                {h.pendingInvitations ? ` · ${t('admin.households.pending', { count: h.pendingInvitations })}` : ''} · {fmtDate(h.createdAt)}
              </AppText>
            </Pressable>
          ))}
        </Card>
      ) : null}
      {q.data ? <Pager page={page} pageSize={q.data.pageSize} total={q.data.total} onChange={setPage} /> : null}
    </Screen>
  );
}
