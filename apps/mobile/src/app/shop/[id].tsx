import type { ListItemDto } from '@freshhome/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ItemRow } from '@/components/lists/ItemRow';
import { basketCents, groupByCategory } from '@/components/lists/listUtils';
import { toast } from '@/components/Toaster';
import { AppText, Card, EmptyState, Icon, InlineAlert, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { parsePriceInput, useList, useUpdateItem } from '@/lib/lists';
import { useActiveHousehold } from '@/lib/queries';
import { overlineCase } from '@/lib/text';
import { useTheme } from '@/theme/theme';

/** Optional "what did it cost" field on bought items; feeds the live basket total. */
function PriceField({ item, onSave }: { item: ListItemDto; onSave: (cents: number | null) => void }) {
  const { t } = useTranslation();
  const { colors, radius, space, typography } = useTheme();
  const [v, setV] = useState(item.actualPriceCents == null ? '' : (item.actualPriceCents / 100).toFixed(2).replace('.', ','));
  const commit = () => {
    const cents = parsePriceInput(v);
    if (cents === undefined || cents === item.actualPriceCents) return;
    onSave(cents);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginRight: space.lg }}>
      <TextInput
        value={v}
        onChangeText={setV}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="decimal-pad"
        placeholder={t('lists.pricePlaceholder')}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={`${t('lists.price')}: ${item.name}`}
        style={[
          typography.body,
          { width: 84, textAlign: 'right', color: colors.text, backgroundColor: colors.surfaceMuted, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 8 },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        ]}
      />
      <AppText variant="subhead" tone="secondary">
        €
      </AppText>
    </View>
  );
}

export default function SupermarketMode() {
  const { t } = useTranslation();
  const { colors, space, radius, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { household } = useActiveHousehold();
  const q = useList(id);
  const householdId = q.data?.householdId ?? household?.id ?? '';
  const update = useUpdateItem(id!, householdId);
  const [showBought, setShowBought] = useState(false);
  const readOnly = household?.role === 'READ_ONLY';

  const close = () => (router.canGoBack() ? router.back() : router.replace(`/list/${id}` as never));
  // "Τέλος αγορών": with bought items → review what goes home; otherwise just leave.
  const finish = () => (!readOnly && q.data?.items.some((i) => i.state === 'PURCHASED') ? router.replace(`/checkout/${id}` as never) : close());

  if (!q.data) {
    return <View style={{ flex: 1, backgroundColor: colors.background, padding: space.lg, paddingTop: insets.top + space.lg }}>{q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={300} />}</View>;
  }

  const items = q.data.items;
  const pending = items.filter((i) => i.state === 'PENDING');
  const bought = items.filter((i) => i.state === 'PURCHASED');
  const total = pending.length + bought.length;
  const basket = basketCents(items);
  const ratio = total ? bought.length / total : 0;

  const check = async (item: ListItemDto) => {
    if (readOnly) return;
    const toBought = item.state === 'PENDING';
    if (toBought) haptic.success();
    else haptic.select();
    try {
      const updated = await update.mutateAsync({ item, patch: { state: toBought ? 'PURCHASED' : 'PENDING' } });
      if (toBought) {
        toast({ message: t('lists.checked', { name: item.name }), actionLabel: t('lists.undo'), onAction: () => update.mutate({ item: updated, patch: { state: 'PENDING' } }) });
      }
    } catch {
      /* surfaced by the hook */
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Sticky progress header */}
      <View style={[{ backgroundColor: colors.surface, paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm, borderBottomWidth: 1, borderBottomColor: colors.hairline }, elevation(1)]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText variant="title3" numberOfLines={1} style={{ flex: 1 }}>
            {q.data.name}
          </AppText>
          <Pressable accessibilityRole="button" onPress={finish} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: space.md }}>
            <AppText variant="subheadStrong" tone="accent">
              {t('lists.shopDone')}
            </AppText>
          </Pressable>
        </View>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: bought.length }} style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.accentSoft, overflow: 'hidden' }}>
          <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: colors.accent, borderRadius: radius.pill }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="subhead" tone="secondary">
            {t('lists.remaining')}: <AppText variant="subheadStrong">{pending.length}</AppText>
          </AppText>
          <AppText variant="subhead" tone="secondary" accessibilityLiveRegion="polite">
            {t('lists.basket')}: <AppText variant="subheadStrong" style={{ fontVariant: ['tabular-nums'] }}>{formatCurrency(basket.cents, 'EUR')}</AppText>
            {basket.unpriced ? ` (${t('lists.partialTotal', { count: basket.unpriced })})` : ''}
          </AppText>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 120, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {readOnly ? <InlineAlert tone="info" message={t('lists.readOnly')} /> : null}
        {total === 0 ? (
          <Card>
            <EmptyState icon="cart" title={t('lists.empty')} body={t('lists.emptyBody')} />
          </Card>
        ) : null}
        {total > 0 && pending.length === 0 ? (
          <Card tone="accent">
            <EmptyState icon="check" title={t('lists.allDone')} body={`${t('lists.basket')}: ${formatCurrency(basket.cents, 'EUR')}`} />
          </Card>
        ) : null}

        {groupByCategory(pending).map((g) => (
          <View key={g.category} style={{ gap: space.xs }}>
            <AppText variant="overline" tone="secondary" style={{ marginLeft: space.sm }}>
              {overlineCase(t(`categories.${g.category}`))}
            </AppText>
            <Card padded={false}>
              {g.items.map((item, idx) => (
                <View key={item.id} style={{ borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
                  <ItemRow item={item} large readOnly={readOnly} onToggle={() => void check(item)} onPress={readOnly ? undefined : () => void check(item)} />
                </View>
              ))}
            </Card>
          </View>
        ))}

        {bought.length > 0 ? (
          <View style={{ gap: space.xs }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showBought }} onPress={() => setShowBought((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 48, marginLeft: space.sm }}>
              <AppText variant="overline" tone="secondary">
                {overlineCase(t('lists.purchased', { count: bought.length }))}
              </AppText>
              <View style={{ transform: [{ rotate: showBought ? '90deg' : '0deg' }] }}>
                <Icon name="chevronRight" size={14} color={colors.textSecondary} />
              </View>
            </Pressable>
            {showBought ? (
              <Card padded={false}>
                {bought.map((item, idx) => (
                  <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
                    <View style={{ flex: 1 }}>
                      <ItemRow item={item} readOnly={readOnly} onToggle={() => void check(item)} />
                    </View>
                    {!readOnly ? <PriceField item={item} onSave={(cents) => update.mutate({ item, patch: { actualPriceCents: cents } })} /> : null}
                  </View>
                ))}
              </Card>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
