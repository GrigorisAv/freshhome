import type { ListItemDto } from '@freshhome/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { ItemEditor } from '@/components/lists/ItemEditor';
import { ItemRow } from '@/components/lists/ItemRow';
import { groupByCategory } from '@/components/lists/listUtils';
import { QuickAdd } from '@/components/lists/QuickAdd';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { newId, useAddItem, useClearPurchased, useList, useUpdateItem } from '@/lib/lists';
import { useActiveHousehold } from '@/lib/queries';
import { overlineCase } from '@/lib/text';
import { useTheme } from '@/theme/theme';

export default function ListDetail() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const { id, add } = useLocalSearchParams<{ id: string; add?: string }>();
  const { household } = useActiveHousehold();
  const q = useList(id);
  const householdId = q.data?.householdId ?? household?.id ?? '';
  const addItem = useAddItem(id!, householdId);
  const updateItem = useUpdateItem(id!, householdId);
  const clearPurchased = useClearPurchased(id!, householdId);
  const [editing, setEditing] = useState<string | null>(null);
  const [showBought, setShowBought] = useState(true);
  const readOnly = household?.role === 'READ_ONLY';

  if (!q.data) {
    return (
      <Screen>
        {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={240} />}
      </Screen>
    );
  }
  const list = q.data;
  const pending = list.items.filter((i) => i.state === 'PENDING');
  const bought = list.items.filter((i) => i.state === 'PURCHASED');
  const total = pending.length + bought.length;

  const toggle = (item: ListItemDto) => {
    haptic.select();
    updateItem.mutate({ item, patch: { state: item.state === 'PURCHASED' ? 'PENDING' : 'PURCHASED' } });
  };
  const remove = async (item: ListItemDto) => {
    setEditing(null);
    try {
      const removed = await updateItem.mutateAsync({ item, patch: { state: 'REMOVED' } });
      toast({
        message: t('lists.removed', { name: item.name }),
        actionLabel: t('lists.undo'),
        onAction: () => updateItem.mutate({ item: removed, patch: { state: item.state } }),
      });
    } catch {
      /* error toast handled in the hook */
    }
  };

  const renderRows = (items: ListItemDto[]) =>
    items.map((item, idx) => (
      <View key={item.id} style={{ borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
        <ItemRow item={item} onToggle={() => toggle(item)} onPress={readOnly ? undefined : () => setEditing(editing === item.id ? null : item.id)} readOnly={readOnly} showAuthor={household ? household.members.length > 1 : false} />
        {editing === item.id ? (
          <ItemEditor item={item} onSave={(patch) => updateItem.mutate({ item, patch })} onDelete={() => void remove(item)} onClose={() => setEditing(null)} />
        ) : null}
      </View>
    ));

  return (
    <Screen
      wide
      title={list.name}
      subtitle={`${t('lists.progress', { done: bought.length, total })}${list.estimatedTotalCents ? ` · ${t('lists.estimatedTotal')} ${formatCurrency(list.estimatedTotalCents, 'EUR')}` : ''}${list.unpricedItems && list.estimatedTotalCents ? ` (${t('lists.partialTotal', { count: list.unpricedItems })})` : ''}`}
      headerRight={
        total > 0 ? <Button title={t('lists.supermarketShort')} icon="cart" size="md" fullWidth={false} onPress={() => router.push(`/shop/${list.id}` as never)} /> : undefined
      }
      keyboard
    >
      {readOnly ? <InlineAlert tone="info" message={t('lists.readOnly')} /> : <QuickAdd householdId={householdId} autoFocus={add === '1'} exclude={pending.map((i) => i.name)} onAdd={(input) => addItem.mutate({ ...input, id: newId() })} />}

      {pending.length > 0 ? (
        <Pressable accessibilityRole="button" accessibilityHint={t('lists.prices.openHint')} onPress={() => router.push(`/prices/${list.id}` as never)}>
          {({ pressed }) => (
            <Card tone="accent" style={{ opacity: pressed ? 0.85 : 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Icon name="wallet" size={22} color={colors.accentStrong} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="headline">{t('lists.prices.open')}</AppText>
                  <AppText variant="footnote" tone="secondary">
                    {t('lists.prices.openHint')}
                  </AppText>
                </View>
                <Icon name="chevronRight" size={16} color={colors.textSecondary} />
              </View>
            </Card>
          )}
        </Pressable>
      ) : null}

      {total === 0 ? (
        <Card>
          <EmptyState icon="list" title={t('lists.empty')} body={t('lists.emptyBody')} />
        </Card>
      ) : null}
      {pending.length === 0 && bought.length > 0 ? <InlineAlert tone="info" message={t('lists.allDone')} /> : null}

      {groupByCategory(pending).map((g) => (
        <View key={g.category} style={{ gap: space.xs }}>
          <AppText variant="overline" tone="secondary" style={{ marginLeft: space.sm }} accessibilityRole="header">
            {overlineCase(t(`categories.${g.category}`))}
          </AppText>
          <Card padded={false}>{renderRows(g.items)}</Card>
        </View>
      ))}

      {bought.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showBought }} onPress={() => setShowBought((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44, marginLeft: space.sm }}>
            <AppText variant="overline" tone="secondary">
              {overlineCase(t('lists.purchased', { count: bought.length }))}
            </AppText>
            <View style={{ transform: [{ rotate: showBought ? '90deg' : '0deg' }] }}>
              <Icon name="chevronRight" size={14} color={colors.textSecondary} />
            </View>
          </Pressable>
          {showBought ? <Card padded={false}>{renderRows(bought)}</Card> : null}
          {!readOnly ? <Button title={t('lists.clearPurchased')} variant="ghost" size="md" onPress={() => clearPurchased.mutate()} loading={clearPurchased.isPending} /> : null}
        </View>
      ) : null}
    </Screen>
  );
}
