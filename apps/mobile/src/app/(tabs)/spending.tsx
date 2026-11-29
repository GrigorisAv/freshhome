import type { BudgetPeriodDto, SpendingSummaryDto } from '@freshhome/shared';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { BarChart, Section, StatTile, TileGrid } from '@/components/admin/AdminKit';
import { BudgetCard } from '@/components/spending/BudgetCard';
import { AddPurchase, PurchaseRow } from '@/components/spending/Purchases';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Segmented, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { useActiveHousehold } from '@/lib/queries';
import { periodLabel, shortPeriodLabel, useSpending, useSpendingActions } from '@/lib/spending';
import { useTheme } from '@/theme/theme';

const eur = (c: number) => formatCurrency(c, 'EUR');

/** Facts computed from the household's own records only; nothing is shown without data behind it. */
function insights(t: TFunction, s: SpendingSummaryDto): string[] {
  const out: string[] = [];
  const allocated = s.byCategory.reduce((sum, c) => sum + c.cents, 0);
  const top = s.byCategory[0];
  if (top && allocated > 0 && s.byCategory.length > 1) out.push(t('spending.insightTopCategory', { category: t(`categories.${top.categoryCode}`), percent: Math.round((top.cents / allocated) * 100) }));
  if (!s.isCurrent && s.previousSpentCents > 0 && s.spentCents > 0) {
    const change = Math.round(((s.spentCents - s.previousSpentCents) / s.previousSpentCents) * 100);
    if (change >= 5) out.push(t('spending.insightUp', { percent: change }));
    if (change <= -5) out.push(t('spending.insightDown', { percent: -change }));
  }
  if (s.waste.estimatedCents > 0) out.push(t('spending.insightWaste', { amount: eur(s.waste.estimatedCents) }));
  return out;
}

function Bars({ rows, total }: { rows: Array<{ key: string; label: string; cents: number; hint?: string }>; total: number }) {
  const { colors, space, radius } = useTheme();
  return (
    <Card>
      <View style={{ gap: space.md }}>
        {rows.map((r) => (
          <View key={r.key} style={{ gap: 4 }} accessible accessibilityLabel={`${r.label}: ${eur(r.cents)}`}>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <AppText variant="subhead" style={{ flex: 1 }} numberOfLines={1}>
                {r.label}
                {r.hint ? <AppText variant="footnote" tone="secondary">{`  ${r.hint}`}</AppText> : null}
              </AppText>
              <AppText variant="subheadStrong" style={{ fontVariant: ['tabular-nums'] }}>
                {eur(r.cents)}
              </AppText>
            </View>
            <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
              <View style={{ width: `${total ? Math.max(2, (r.cents / total) * 100) : 0}%`, height: '100%', backgroundColor: colors.accent, borderRadius: radius.pill }} />
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

export default function SpendingTab() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const { household } = useActiveHousehold();
  const [periodChoice, setPeriod] = useState<BudgetPeriodDto | null>(null);
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Default to the budget's own period once known.
  const probe = useSpending(household?.id, periodChoice ?? 'MONTH', periodChoice ? offset : 0);
  const period = periodChoice ?? probe.data?.budget?.period ?? 'MONTH';
  const q = useSpending(household?.id, period, offset);
  const actions = useSpendingActions(household?.id ?? '');
  const readOnly = household?.role === 'READ_ONLY';
  const s = q.data;

  const header = (
    <View style={{ gap: space.md }}>
      <Segmented
        accessibilityLabel={t('spending.periodLabel')}
        value={period}
        onChange={(v) => {
          setPeriod(v);
          setOffset(0);
        }}
        options={[{ value: 'WEEK', label: t('spending.week') }, { value: 'MONTH', label: t('spending.month') }]}
      />
      {s ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('spending.previous')} onPress={() => setOffset((o) => Math.max(-60, o - 1))} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" size={20} color={colors.accentStrong} />
          </Pressable>
          <AppText variant="headline" accessibilityRole="header">
            {periodLabel(period, s.start, s.end)}
          </AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={t('spending.next')} disabled={offset >= 0} onPress={() => setOffset((o) => Math.min(0, o + 1))} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: offset >= 0 ? 0.3 : 1 }}>
            <Icon name="chevronRight" size={20} color={colors.accentStrong} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  if (!s) {
    return (
      <Screen title={t('spending.title')} tabBarInset wide>
        {header}
        {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={220} />}
      </Screen>
    );
  }

  const change = s.previousSpentCents > 0 ? Math.round(((s.spentCents - s.previousSpentCents) / s.previousSpentCents) * 100) : null;
  const allocatedTotal = s.byCategory.reduce((sum, c) => sum + c.cents, 0) + s.unallocatedCents;
  const facts = insights(t, s);

  return (
    <Screen
      title={t('spending.title')}
      tabBarInset
      wide
      keyboard
      refreshing={q.isRefetching && !q.isPlaceholderData}
      onRefresh={() => void q.refetch()}
      headerRight={!readOnly && !adding ? <Button title={t('spending.addPurchase')} icon="add" size="md" variant="secondary" fullWidth={false} onPress={() => setAdding(true)} /> : undefined}
    >
      {header}
      {readOnly ? <InlineAlert tone="info" message={t('spending.readOnly')} /> : null}
      {adding ? (
        <Section title={t('spending.addPurchaseTitle')}>
          <AddPurchase today={s.today} actions={actions} onDone={() => setAdding(false)} />
        </Section>
      ) : null}

      <BudgetCard s={s} actions={actions} readOnly={readOnly} />
      {s.unpricedPurchases ? <InlineAlert tone="warning" message={t('spending.unpriced', { count: s.unpricedPurchases })} /> : null}

      <TileGrid>
        <StatTile label={t('spending.tiles.purchases')} value={String(s.purchasesCount)} />
        <StatTile
          label={t('spending.tiles.vsPrevious')}
          value={change == null ? '—' : change === 0 ? t('spending.tiles.same') : `${change > 0 ? '+' : '−'}${Math.abs(change)}%`}
          hint={change == null ? t('spending.tiles.noPrevious') : eur(s.previousSpentCents)}
        />
        <StatTile
          label={t('spending.tiles.waste')}
          value={eur(s.waste.estimatedCents)}
          hint={s.waste.unpricedEvents ? `${t('spending.tiles.wasteHint')} · ${t('spending.tiles.wasteUnpriced', { count: s.waste.unpricedEvents })}` : t('spending.tiles.wasteHint')}
          tone={s.waste.estimatedCents > 0 ? 'warning' : 'default'}
        />
      </TileGrid>

      {facts.length ? (
        <Section title={t('spending.insights')}>
          <Card tone="accent">
            <View style={{ gap: space.sm }}>
              {facts.map((f) => (
                <View key={f} style={{ flexDirection: 'row', gap: space.sm }}>
                  <Icon name="sparkles" size={16} color={colors.accentStrong} />
                  <AppText variant="subhead" style={{ flex: 1 }}>
                    {f}
                  </AppText>
                </View>
              ))}
            </View>
          </Card>
        </Section>
      ) : null}

      {s.trend.some((p) => p.cents > 0) ? (
        <Section title={t('spending.trend')}>
          <Card>
            <BarChart
              data={s.trend.map((p) => ({ key: p.start, label: shortPeriodLabel(period, p.start), value: p.cents, display: eur(p.cents) }))}
              tableHeaders={[t('spending.trendPeriod'), t('spending.trendAmount')]}
              height={140}
            />
          </Card>
        </Section>
      ) : null}

      {s.byCategory.length ? (
        <Section title={t('spending.byCategory')} note={t('spending.byCategoryNote')}>
          <Bars
            total={allocatedTotal}
            rows={[
              ...s.byCategory.map((c) => ({ key: c.categoryCode, label: t(`categories.${c.categoryCode}`), cents: c.cents })),
              ...(s.unallocatedCents ? [{ key: '_rest', label: t('spending.unallocated'), cents: s.unallocatedCents }] : []),
            ]}
          />
        </Section>
      ) : null}

      {s.byStore.length > 1 || (s.byStore[0] && s.byStore[0].name) ? (
        <Section title={t('spending.byStore')}>
          <Bars total={s.spentCents} rows={s.byStore.map((r) => ({ key: r.name ?? '_none', label: r.name ?? t('spending.noStore'), cents: r.cents, hint: t('spending.storeCount', { count: r.count }) }))} />
        </Section>
      ) : null}

      <Section title={t('spending.history')}>
        {s.purchases.length ? (
          <Card padded={false}>
            {s.purchases.map((p, idx) => (
              <View key={p.id} style={{ borderTopWidth: idx ? 1 : 0, borderTopColor: colors.hairline }}>
                <PurchaseRow p={p} today={s.today} actions={actions} readOnly={readOnly} expanded={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} />
              </View>
            ))}
          </Card>
        ) : (
          <Card>
            <EmptyState icon="wallet" title={t('spending.historyEmpty')} body={t('spending.historyEmptyBody')} />
          </Card>
        )}
      </Section>
    </Screen>
  );
}
