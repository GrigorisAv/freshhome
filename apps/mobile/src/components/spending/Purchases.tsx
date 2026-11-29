import { daysBetween, type PurchaseDto } from '@freshhome/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Badge } from '@/components/admin/AdminKit';
import { toast } from '@/components/Toaster';
import { AppText, Button, Icon, TextField } from '@/components/ui';
import { confirmAction } from '@/lib/dialogs';
import { formatCurrency } from '@/lib/format';
import { isoToInput, parseDateInput } from '@/lib/inventory';
import { newId, parsePriceInput } from '@/lib/lists';
import { shortDate, type useSpendingActions } from '@/lib/spending';
import { useTheme } from '@/theme/theme';

const centsToInput = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));

/** Shared fields for a new purchase or editing one. */
function PurchaseForm({
  initial,
  today,
  showTotalHint,
  onSubmit,
  onCancel,
  extra,
  busy,
}: {
  initial: { total: string; store: string; note: string; date: string };
  today: string;
  showTotalHint: boolean;
  onSubmit: (v: { totalCents: number | null; storeName: string; note: string; date: string | null }) => void;
  onCancel: () => void;
  extra?: React.ReactNode;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const { space, colors, radius } = useTheme();
  const [total, setTotal] = useState(initial.total);
  const [store, setStore] = useState(initial.store);
  const [note, setNote] = useState(initial.note);
  const [date, setDate] = useState(initial.date);
  const [errors, setErrors] = useState<{ total?: string; date?: string }>({});
  const submit = () => {
    const cents = parsePriceInput(total);
    const iso = parseDateInput(date);
    const e: typeof errors = {};
    if (cents === undefined) e.total = t('spending.invalidAmount');
    if (iso === 'invalid' || (iso && daysBetween(today, iso) > 0)) e.date = t('spending.dateInvalid');
    setErrors(e);
    if (e.total || e.date) return;
    onSubmit({ totalCents: cents ?? null, storeName: store.trim(), note: note.trim(), date: iso === 'invalid' ? null : iso });
  };
  return (
    <View style={{ gap: space.md, padding: space.lg, backgroundColor: colors.surfaceMuted, borderRadius: radius.md }}>
      <TextField label={t('spending.total')} hint={showTotalHint ? t('spending.totalHint') : undefined} value={total} onChangeText={setTotal} keyboardType="decimal-pad" placeholder="0,00" error={errors.total} maxLength={10} autoFocus />
      <TextField label={t('spending.store')} placeholder={t('spending.storePlaceholder')} value={store} onChangeText={setStore} maxLength={60} />
      <TextField label={t('spending.date')} hint={t('spending.dateHint')} placeholder={isoToInput(today)} value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" error={errors.date} maxLength={10} />
      <TextField label={t('spending.note')} value={note} onChangeText={setNote} maxLength={120} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button title={t('spending.save')} size="md" fullWidth={false} onPress={submit} loading={busy} />
        <Button title={t('spending.cancel')} size="md" variant="ghost" fullWidth={false} onPress={onCancel} />
        {extra}
      </View>
    </View>
  );
}

export function AddPurchase({ today, actions, onDone }: { today: string; actions: ReturnType<typeof useSpendingActions>; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <PurchaseForm
      initial={{ total: '', store: '', note: '', date: '' }}
      today={today}
      showTotalHint={false}
      busy={actions.addPurchase.isPending}
      onCancel={onDone}
      onSubmit={async (v) => {
        if (v.totalCents == null || v.totalCents < 1) return toast({ message: t('spending.invalidAmount') });
        try {
          await actions.addPurchase.mutateAsync({ id: newId(), totalCents: v.totalCents, ...(v.storeName ? { storeName: v.storeName } : {}), ...(v.note ? { note: v.note } : {}), ...(v.date ? { date: v.date } : {}) });
          toast({ message: t('spending.saved') });
          onDone();
        } catch {
          /* toast from hook */
        }
      }}
    />
  );
}

export function PurchaseRow({ p, today, actions, readOnly, expanded, onToggle }: { p: PurchaseDto; today: string; actions: ReturnType<typeof useSpendingActions>; readOnly: boolean; expanded: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const title = p.storeName ?? p.listName ?? p.note ?? t('spending.noStore');
  const meta = [shortDate(p.date), p.itemsCount ? t('spending.itemsPriced', { priced: p.pricedItems, items: p.itemsCount }) : null, p.completedBy ? t('spending.by', { name: p.completedBy.displayName.split(' ')[0] }) : null].filter(Boolean).join(' · ');
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${title}, ${meta}, ${p.totalCents != null ? formatCurrency(p.totalCents, 'EUR') : t('spending.noTotal')}`}
        disabled={readOnly}
        onPress={onToggle}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <AppText variant="body" numberOfLines={1} style={{ flexShrink: 1 }}>
              {title}
            </AppText>
            {p.manual ? <Badge label={t('spending.manualBadge')} /> : p.totalEnteredManually ? <Badge label={t('spending.receiptBadge')} tone="accent" /> : null}
          </View>
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            {meta}
          </AppText>
        </View>
        <AppText variant="subheadStrong" tone={p.totalCents == null ? 'warning' : 'primary'} style={{ fontVariant: ['tabular-nums'] }}>
          {p.totalCents != null ? formatCurrency(p.totalCents, 'EUR') : t('spending.noTotal')}
        </AppText>
        {!readOnly ? <Icon name="chevronRight" size={14} color={colors.textTertiary} /> : null}
      </Pressable>
      {expanded ? (
        <View style={{ paddingHorizontal: space.sm, paddingBottom: space.sm }}>
          <PurchaseForm
            initial={{ total: p.totalEnteredManually || p.manual ? centsToInput(p.totalCents) : '', store: p.storeName ?? '', note: p.note ?? '', date: isoToInput(p.date) }}
            today={today}
            showTotalHint={!p.manual}
            busy={actions.updatePurchase.isPending}
            onCancel={onToggle}
            onSubmit={async (v) => {
              if (p.manual && (v.totalCents == null || v.totalCents < 1)) return toast({ message: t('spending.invalidAmount') });
              try {
                await actions.updatePurchase.mutateAsync({
                  id: p.id,
                  body: {
                    // Empty receipt total on a list trip → back to the item sum.
                    ...(v.totalCents != null ? { totalCents: v.totalCents } : p.totalEnteredManually && !p.manual ? { totalCents: null } : {}),
                    storeName: v.storeName || null,
                    note: v.note || null,
                    ...(v.date && v.date !== p.date ? { date: v.date } : {}),
                  },
                });
                toast({ message: t('spending.saved') });
                onToggle();
              } catch {
                /* toast from hook */
              }
            }}
            extra={
              p.manual ? (
                <Button
                  title={t('spending.delete')}
                  icon="trash"
                  size="md"
                  variant="ghost"
                  fullWidth={false}
                  onPress={async () => {
                    const ok = await confirmAction({ title: t('spending.deleteConfirmTitle'), message: t('spending.deleteConfirmBody'), confirm: t('spending.delete'), cancel: t('spending.cancel'), destructive: true });
                    if (!ok) return;
                    await actions.deletePurchase.mutateAsync(p.id);
                    toast({ message: t('spending.deleted') });
                  }}
                />
              ) : null
            }
          />
        </View>
      ) : null}
    </View>
  );
}
