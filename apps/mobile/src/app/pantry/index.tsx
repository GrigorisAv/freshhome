import type { BatchDto, LowStockDto } from '@freshhome/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { BatchActions } from '@/components/pantry/BatchActions';
import { BatchRow } from '@/components/pantry/BatchRow';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { locationLabel, useInventory, usePantryActions } from '@/lib/inventory';
import { formatQuantity, listKeys, listsApi, newId, useLists } from '@/lib/lists';
import { useActiveHousehold } from '@/lib/queries';
import { overlineCase } from '@/lib/text';
import { useTheme } from '@/theme/theme';

type Filter = 'ALL' | 'PENDING' | string;

export default function Pantry() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ filter?: string }>();
  const { household } = useActiveHousehold();
  const inv = useInventory(household?.id);
  const actions = usePantryActions(household?.id ?? '');
  const lists = useLists(household?.id);
  const [filter, setFilter] = useState<Filter>(params.filter === 'PENDING' ? 'PENDING' : 'ALL');
  const [open, setOpen] = useState<string | null>(null);
  const readOnly = household?.role === 'READ_ONLY';

  if (!inv.data) {
    return <Screen title={t('pantry.title')}>{inv.error ? <InlineAlert message={errorMessage(t, inv.error)} /> : <Skeleton height={240} />}</Screen>;
  }
  const data = inv.data;
  const { batches, locations } = data;

  const addToList = async (p: LowStockDto) => {
    const list = lists.data?.find((l) => l.isDefault) ?? lists.data?.[0];
    if (!list) return;
    try {
      await listsApi.addItem(list.id, { id: newId(), name: p.name, unit: p.unit, quantity: Math.max(1, p.minimumQuantity - p.usable) });
      void qc.invalidateQueries({ queryKey: listKeys.one(list.id) });
      void qc.invalidateQueries({ queryKey: listKeys.all(household!.id) });
      toast({ message: t('pantry.addedToList', { name: p.name }) });
    } catch (e) {
      toast({ message: errorMessage(t, e) });
    }
  };

  const rows = (items: BatchDto[], showLocation = true) => (
    <Card padded={false}>
      {items.map((b, idx) => (
        <View key={b.id} style={{ borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
          <BatchRow batch={b} locations={locations} showLocation={showLocation} expanded={open === b.id} onPress={readOnly ? undefined : () => setOpen(open === b.id ? null : b.id)} />
          {open === b.id ? <BatchActions key={`${b.id}:${b.version}`} batch={b} locations={locations} today={data.today} actions={actions} onDone={() => setOpen(null)} /> : null}
        </View>
      ))}
    </Card>
  );
  const section = (title: string, items: BatchDto[], showLocation = true) =>
    items.length ? (
      <View key={title} style={{ gap: space.xs }}>
        <AppText variant="overline" tone="secondary" style={{ marginLeft: space.sm }} accessibilityRole="header">
          {overlineCase(title)}
        </AppText>
        {rows(items, showLocation)}
      </View>
    ) : null;

  const expired = batches.filter((b) => b.status === 'EXPIRED');
  const soon = batches.filter((b) => b.status === 'EXPIRING_TODAY' || b.status === 'EXPIRING_SOON');
  const pending = batches.filter((b) => b.expirationPending);
  const rest = batches.filter((b) => b.status === 'AVAILABLE');

  let body: React.ReactNode;
  if (!batches.length) {
    body = (
      <Card>
        <EmptyState icon="inventory" title={t('pantry.empty')} body={t('pantry.emptyBody')} />
      </Card>
    );
  } else if (filter === 'PENDING') {
    body = pending.length ? (
      <>
        <AppText variant="subhead" tone="secondary">
          {t('pantry.queueBody')}
        </AppText>
        {section(t('pantry.sections.pending'), pending)}
      </>
    ) : (
      <InlineAlert tone="info" message={t('pantry.queueNone')} />
    );
  } else if (filter !== 'ALL') {
    const here = batches.filter((b) => b.storageLocationId === filter);
    body = here.length ? rows(here, false) : <InlineAlert tone="info" message={t('pantry.empty')} />;
  } else {
    body = (
      <>
        {section(t('pantry.sections.expired'), expired)}
        {section(t('pantry.sections.soon'), soon)}
        {locations.map((l) => section(locationLabel(t, l), rest.filter((b) => b.storageLocationId === l.id), false))}
        {section(t('pantry.noLocation'), rest.filter((b) => !b.storageLocationId || !locations.some((l) => l.id === b.storageLocationId)), false)}
      </>
    );
  }

  return (
    <Screen
      wide
      title={t('pantry.title')}
      subtitle={t('pantry.subtitle', { count: batches.length })}
      refreshing={inv.isRefetching}
      onRefresh={() => void inv.refetch()}
      headerRight={!readOnly ? <Button title={t('pantry.add')} icon="add" size="md" fullWidth={false} onPress={() => router.push('/pantry/add' as never)} /> : undefined}
      keyboard
    >
      {readOnly ? <InlineAlert tone="info" message={t('pantry.readOnly')} /> : null}

      {data.lowStock.length ? (
        <View style={{ gap: space.xs }}>
          <AppText variant="overline" tone="secondary" style={{ marginLeft: space.sm }} accessibilityRole="header">
            {overlineCase(t('pantry.sections.lowStock'))}
          </AppText>
          <Card padded={false}>
            {data.lowStock.map((p, idx) => (
              <View key={p.productId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="body">{p.name}</AppText>
                  <AppText variant="footnote" tone="secondary">
                    {t('pantry.lowStockLeft', { qty: formatQuantity(p.usable, p.unit), min: formatQuantity(p.minimumQuantity, p.unit) })}
                  </AppText>
                </View>
                {!readOnly ? <Button title={t('pantry.addToList')} icon="cart" size="md" variant="secondary" fullWidth={false} onPress={() => void addToList(p)} /> : null}
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {pending.length && filter !== 'PENDING' && !readOnly ? (
        <Card tone="warning">
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
            <Icon name="calendar" size={22} color={colors.warning} />
            <AppText variant="subhead" style={{ flex: 1 }}>
              {t('pantry.pendingBody', { count: pending.length })}
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', marginTop: space.md }}>
            <Button title={t('pantry.pendingAction')} size="md" fullWidth={false} onPress={() => setFilter('PENDING')} />
          </View>
        </Card>
      ) : null}

      {batches.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          <Chip label={t('pantry.all')} selected={filter === 'ALL'} onPress={() => setFilter('ALL')} />
          {locations
            .filter((l) => batches.some((b) => b.storageLocationId === l.id))
            .map((l) => (
              <Chip key={l.id} label={`${locationLabel(t, l)} · ${batches.filter((b) => b.storageLocationId === l.id).length}`} selected={filter === l.id} onPress={() => setFilter(l.id)} />
            ))}
          {pending.length ? <Chip label={`${t('pantry.sections.pending')} · ${pending.length}`} selected={filter === 'PENDING'} onPress={() => setFilter('PENDING')} /> : null}
        </ScrollView>
      ) : null}

      {body}
    </Screen>
  );
}
