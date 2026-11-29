import { type CheckoutResultDto, type ExpirationDateType, LOCATION_FOR_CATEGORY, type ListDetailDto, type ListItemDto } from '@freshhome/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { ExpiryInput } from '@/components/pantry/ExpiryInput';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { formatQuantity, listKeys, newId, useList } from '@/lib/lists';
import { inventoryApi, inventoryKeys, isoToInput, locationLabel, parseDateInput, useInventory } from '@/lib/inventory';
import { submit as submitOffline, unwrap } from '@/lib/offline';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

interface Choice {
  addToInventory: boolean;
  storageLocationId: string | null;
  date: string;
  type: ExpirationDateType;
}

/** Review after shopping: choose what goes home, where, and (optionally) the printed expiry date. */
export default function Checkout() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { household } = useActiveHousehold();
  const list = useList(id);
  const inv = useInventory(household?.id);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [dateErr, setDateErr] = useState<Record<string, string>>({});
  // One key per review screen: a retry after a dropped connection can never double-add.
  const checkoutKey = useRef(newId()).current;
  const [result, setResult] = useState<CheckoutResultDto | null>(null);
  const [queued, setQueued] = useState(false);

  const submit = useMutation({
    // Through the outbox with the checkout key: offline it is saved and completed on reconnect, exactly once.
    mutationFn: async (body: Parameters<typeof inventoryApi.checkout>[1]): Promise<CheckoutResultDto | null> =>
      unwrap<CheckoutResultDto>(await submitOffline('list.checkout', { listId: id!, householdId: household?.id ?? list.data?.householdId ?? '', body }, body.checkoutKey)),
    onSuccess: (r) => {
      haptic.success();
      if (!r) {
        // Show the outcome now: bought items leave the list; the pantry fills in after syncing.
        qc.setQueryData<ListDetailDto>(listKeys.one(id!), (cur) => (cur ? { ...cur, items: cur.items.filter((i) => i.state !== 'PURCHASED'), purchased: 0 } : cur));
        setQueued(true);
        return;
      }
      setResult(r);
      void qc.invalidateQueries({ queryKey: listKeys.one(id!) });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      if (household) void qc.invalidateQueries({ queryKey: inventoryKeys.one(household.id) });
    },
  });

  if (!list.data || !inv.data) {
    return <Screen title={t('pantry.checkout.title')}>{list.error || inv.error ? <InlineAlert message={errorMessage(t, list.error ?? inv.error)} /> : <Skeleton height={300} />}</Screen>;
  }
  const locations = inv.data.locations;

  if (queued) {
    return (
      <Screen title={t('pantry.checkout.title')}>
        <Card tone="accent">
          <EmptyState icon="offline" title={t('offline.checkoutQueuedTitle')} body={t('offline.checkoutQueuedBody')} />
        </Card>
        <Button title={t('lists.homeOpen')} variant="secondary" onPress={() => router.replace(`/list/${id}` as never)} />
      </Screen>
    );
  }

  if (result) {
    return (
      <Screen title={t('pantry.checkout.title')}>
        <Card tone="accent">
          <EmptyState
            icon="check"
            title={result.batchesCreated ? t('pantry.checkout.done', { count: result.batchesCreated }) : t('pantry.checkout.doneNone')}
            body={result.totalCents != null ? `${t('lists.basket')}: ${formatCurrency(result.totalCents, 'EUR')}` : ''}
          />
        </Card>
        {result.pendingDates ? (
          <Card tone="warning">
            <AppText variant="subhead">{t('pantry.pendingBody', { count: result.pendingDates })}</AppText>
            <View style={{ flexDirection: 'row', marginTop: space.md }}>
              <Button title={t('pantry.pendingAction')} size="md" fullWidth={false} onPress={() => router.replace('/pantry?filter=PENDING' as never)} />
            </View>
          </Card>
        ) : null}
        <Button title={t('pantry.home.open')} icon="inventory" variant="secondary" onPress={() => router.replace('/pantry' as never)} />
        <Button title={t('lists.homeOpen')} variant="ghost" onPress={() => router.replace(`/list/${id}` as never)} />
      </Screen>
    );
  }

  const bought = list.data.items.filter((i) => i.state === 'PURCHASED');
  const remaining = list.data.items.filter((i) => i.state === 'PENDING').length;
  const defaultLocation = (item: ListItemDto) => locations.find((l) => l.kind === LOCATION_FOR_CATEGORY[item.categoryCode])?.id ?? null;
  const choiceFor = (item: ListItemDto): Choice => choices[item.id] ?? { addToInventory: true, storageLocationId: defaultLocation(item), date: '', type: 'UNSPECIFIED' };
  const set = (item: ListItemDto, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [item.id]: { ...choiceFor(item), ...patch } }));

  const confirm = () => {
    const errs: Record<string, string> = {};
    const items = bought.map((i) => {
      const c = choiceFor(i);
      const iso = parseDateInput(c.date);
      if (iso === 'invalid') errs[i.id] = t('pantry.dateInvalid');
      return {
        listItemId: i.id,
        addToInventory: c.addToInventory,
        storageLocationId: c.storageLocationId,
        ...(iso && iso !== 'invalid' ? { expiresOn: iso, expirationType: c.type } : {}),
      };
    });
    setDateErr(errs);
    const firstBad = Object.keys(errs)[0];
    if (firstBad) return setOpen(firstBad);
    submit.mutate({ checkoutKey, items });
  };

  return (
    <Screen title={t('pantry.checkout.title')} subtitle={list.data.name} keyboard>
      <AppText variant="subhead" tone="secondary">
        {t('pantry.checkout.body')}
      </AppText>
      {!bought.length ? (
        <Card>
          <EmptyState icon="cart" title={t('pantry.checkout.nothing')} body="" />
          <Button title={t('pantry.checkout.back')} variant="secondary" onPress={() => router.back()} />
        </Card>
      ) : (
        <>
          <Card padded={false}>
            {bought.map((item, idx) => {
              const c = choiceFor(item);
              const iso = parseDateInput(c.date);
              const loc = locations.find((l) => l.id === c.storageLocationId);
              const meta = c.addToInventory
                ? [locationLabel(t, loc), iso && iso !== 'invalid' ? isoToInput(iso) : t('pantry.datePending')].join(' · ')
                : t('pantry.checkout.notToPantry');
              return (
                <View key={item.id} style={{ borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60 }}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: c.addToInventory }}
                      accessibilityLabel={`${t('pantry.checkout.toPantry')}: ${item.name}`}
                      onPress={() => set(item, { addToInventory: !c.addToInventory })}
                      hitSlop={8}
                      style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: c.addToInventory ? colors.accent : colors.textTertiary, backgroundColor: c.addToInventory ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}
                    >
                      {c.addToInventory ? <Icon name="checkSmall" size={18} color={colors.onAccent} weight="bold" /> : null}
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === item.id }} disabled={!c.addToInventory} onPress={() => setOpen(open === item.id ? null : item.id)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="body" numberOfLines={1} tone={c.addToInventory ? 'primary' : 'tertiary'}>
                          {item.name}
                        </AppText>
                        <AppText variant="footnote" tone={dateErr[item.id] ? 'danger' : 'secondary'} numberOfLines={1}>
                          {formatQuantity(item.quantity, item.unit)} · {meta}
                        </AppText>
                      </View>
                      {c.addToInventory ? (
                        <View style={{ transform: [{ rotate: open === item.id ? '90deg' : '0deg' }] }}>
                          <Icon name="chevronRight" size={14} color={colors.textTertiary} />
                        </View>
                      ) : null}
                    </Pressable>
                  </View>
                  {open === item.id && c.addToInventory ? (
                    <View style={{ gap: space.md, padding: space.lg, backgroundColor: colors.surfaceMuted, marginHorizontal: space.sm, marginBottom: space.sm, borderRadius: 12 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                        {locations.map((l) => (
                          <Chip key={l.id} label={locationLabel(t, l)} selected={c.storageLocationId === l.id} onPress={() => set(item, { storageLocationId: l.id })} />
                        ))}
                      </View>
                      <ExpiryInput
                        value={c.date}
                        onChange={(v) => {
                          set(item, { date: v });
                          setDateErr(({ [item.id]: _drop, ...rest }) => rest);
                        }}
                        type={c.type}
                        onTypeChange={(ty) => set(item, { type: ty })}
                        error={dateErr[item.id]}
                        onSubmit={() => setOpen(null)}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
          <AppText variant="footnote" tone="secondary">
            {t('pantry.checkout.datesLater')}
            {remaining ? ` ${t('pantry.checkout.remaining', { count: remaining })}` : ''}
          </AppText>
          {submit.error ? <InlineAlert message={errorMessage(t, submit.error)} /> : null}
          <Button title={t('pantry.checkout.confirm', { count: bought.length })} icon="check" onPress={confirm} loading={submit.isPending} />
          <Button title={t('pantry.checkout.back')} variant="ghost" onPress={() => router.back()} disabled={submit.isPending} />
        </>
      )}
    </Screen>
  );
}
