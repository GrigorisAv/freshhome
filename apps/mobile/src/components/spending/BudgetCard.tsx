import type { BudgetPeriodDto, SpendingSummaryDto } from '@freshhome/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, Icon, Segmented, TextField } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { parsePriceInput } from '@/lib/lists';
import type { useSpendingActions } from '@/lib/spending';
import { useTheme } from '@/theme/theme';

const eur = (c: number) => formatCurrency(c, 'EUR');

function BudgetEditor({ current, period, actions, onClose }: { current: SpendingSummaryDto['budget']; period: BudgetPeriodDto; actions: ReturnType<typeof useSpendingActions>; onClose: () => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [amount, setAmount] = useState(current ? (current.amountCents / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') : '');
  const [per, setPer] = useState<BudgetPeriodDto>(current?.period ?? period);
  const [err, setErr] = useState<string>();
  const save = async () => {
    const cents = parsePriceInput(amount);
    if (cents == null || cents < 100) return setErr(cents === undefined || cents == null ? t('spending.invalidAmount') : t('validation.budgetMin'));
    try {
      await actions.setBudget.mutateAsync({ period: per, amountCents: cents });
      toast({ message: t('spending.budgetSaved') });
      onClose();
    } catch {
      /* toast from hook */
    }
  };
  return (
    <View style={{ gap: space.md }}>
      <TextField label={t('spending.budgetAmount')} value={amount} onChangeText={(v) => { setAmount(v); setErr(undefined); }} keyboardType="decimal-pad" placeholder="400" error={err} autoFocus maxLength={9} onSubmitEditing={() => void save()} />
      <View style={{ gap: space.xs }}>
        <AppText variant="footnote" tone="secondary">
          {t('spending.budgetPeriod')}
        </AppText>
        <Segmented accessibilityLabel={t('spending.budgetPeriod')} value={per} onChange={setPer} options={[{ value: 'WEEK', label: t('spending.week') }, { value: 'MONTH', label: t('spending.month') }]} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button title={t('spending.save')} size="md" fullWidth={false} onPress={() => void save()} loading={actions.setBudget.isPending} />
        <Button title={t('spending.cancel')} size="md" variant="ghost" fullWidth={false} onPress={onClose} />
        {current ? (
          <Button
            title={t('spending.removeBudget')}
            size="md"
            variant="ghost"
            fullWidth={false}
            onPress={async () => {
              await actions.setBudget.mutateAsync({ period: current.period, amountCents: null });
              toast({ message: t('spending.budgetRemoved') });
              onClose();
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

/** Spent vs budget with an honest remaining/over line and a clearly-labelled straight-line projection. */
export function BudgetCard({ s, actions, readOnly }: { s: SpendingSummaryDto; actions: ReturnType<typeof useSpendingActions>; readOnly: boolean }) {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const [editing, setEditing] = useState(false);
  const matches = s.budget?.period === s.period && s.usedPercent != null;
  const pct = s.usedPercent ?? 0;
  const barColor = pct >= 100 ? colors.danger : pct >= 80 ? colors.warning : colors.accent;

  return (
    <Card>
      <View style={{ gap: space.md }}>
        <View style={{ gap: 2 }}>
          <AppText variant="footnote" tone="secondary">
            {t('spending.spent')}
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
            <AppText variant="title1" style={{ fontVariant: ['tabular-nums'] }} accessibilityLiveRegion="polite">
              {eur(s.spentCents)}
            </AppText>
            {matches ? (
              <AppText variant="subhead" tone="secondary">
                {t('spending.of', { amount: eur(s.budget!.amountCents) })}
              </AppText>
            ) : null}
          </View>
        </View>

        {matches ? (
          <>
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.min(pct, 100) }} style={{ height: 10, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(pct, 100)}%`, height: '100%', backgroundColor: barColor, borderRadius: radius.pill }} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              {pct >= 80 ? <Icon name="alert" size={16} color={pct >= 100 ? colors.danger : colors.warning} /> : null}
              <AppText variant="subheadStrong" tone={pct >= 100 ? 'danger' : pct >= 80 ? 'warning' : 'primary'}>
                {s.remainingCents! >= 0 ? t('spending.remaining', { amount: eur(s.remainingCents!) }) : t('spending.over', { amount: eur(-s.remainingCents!) })} · {pct}%
              </AppText>
            </View>
          </>
        ) : s.budget ? (
          <AppText variant="footnote" tone="secondary">
            {t(`spending.budgetOtherPeriod_${s.budget.period}`, { amount: eur(s.budget.amountCents) })}
          </AppText>
        ) : !editing ? (
          <View style={{ gap: 2 }}>
            <AppText variant="subheadStrong">{t('spending.noBudget')}</AppText>
            <AppText variant="footnote" tone="secondary">
              {t('spending.noBudgetBody')}
            </AppText>
          </View>
        ) : null}

        {s.projectedCents != null ? (
          <View style={{ gap: 2 }}>
            <AppText variant="footnote">{t('spending.projected', { amount: eur(s.projectedCents) })}</AppText>
            <AppText variant="caption" tone="tertiary">
              {t('spending.projectedNote')}
            </AppText>
          </View>
        ) : null}

        {editing ? (
          <BudgetEditor current={s.budget} period={s.period} actions={actions} onClose={() => setEditing(false)} />
        ) : !readOnly ? (
          <View style={{ flexDirection: 'row' }}>
            <Button title={s.budget ? t('spending.editBudget') : t('spending.setBudget')} icon={s.budget ? undefined : 'wallet'} size="md" variant={s.budget ? 'ghost' : 'secondary'} fullWidth={false} onPress={() => setEditing(true)} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}
