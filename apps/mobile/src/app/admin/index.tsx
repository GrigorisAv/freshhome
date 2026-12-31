import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Section, StatTile, TileGrid } from '@/components/admin/AdminKit';
import { AppText, Button, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { adminApi, compact, pct } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { useBillingEnabled } from '@/lib/queries';

export default function AdminOverview() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminApi.overview, refetchInterval: 60_000 });
  const loc = intlLocale();
  const d = q.data;
  // Subscriptions, revenue and payouts only mean something when billing is switched on.
  const billingEnabled = useBillingEnabled() === true;
  const n = (v: number) => compact(v, loc);
  const eur = (c: number) => formatCurrency(c, 'EUR');

  return (
    <Screen
      wide
      title={t('admin.nav.overview')}
      subtitle={d ? t('admin.updated', { time: new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }).format(new Date(d.generatedAt)) }) : undefined}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
    >
      {q.error ? (
        <>
          <InlineAlert message={errorMessage(t, q.error)} />
          <Button title={t('common.retry')} variant="secondary" onPress={() => void q.refetch()} />
        </>
      ) : null}
      {!d && !q.error ? (
        <TileGrid>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} width={200} height={96} />
          ))}
        </TileGrid>
      ) : null}
      {d ? (
        <>
          <Section title={t('admin.sections.people')}>
            <TileGrid>
              <StatTile label={t('admin.kpi.users')} value={n(d.users.total)} />
              <StatTile label={t('admin.kpi.familyMembers')} value={n(d.users.familyMembers)} />
              <StatTile label={t('admin.kpi.complimentary')} value={n(d.users.complimentary)} />
            </TileGrid>
          </Section>
          {billingEnabled ? (
            <>
            <Section title={t('admin.sections.subscriptions')}>
              <TileGrid>
                <StatTile label={t('admin.kpi.active')} value={n(d.subscriptions.active)} />
                <StatTile label={t('admin.kpi.trialing')} value={n(d.subscriptions.trialing)} />
                <StatTile label={t('admin.kpi.personal')} value={n(d.subscriptions.personal)} />
                <StatTile label={t('admin.kpi.family')} value={n(d.subscriptions.family)} />
                <StatTile label={t('admin.kpi.pastDue')} value={n(d.subscriptions.pastDue)} tone={d.subscriptions.pastDue > 0 ? 'warning' : 'default'} />
                <StatTile label={t('admin.kpi.failed30')} value={n(d.failedPayments30d)} tone={d.failedPayments30d > 0 ? 'danger' : 'default'} />
                <StatTile label={t('admin.kpi.canceled')} value={n(d.subscriptions.canceled)} />
                <StatTile label={t('admin.kpi.expired')} value={n(d.subscriptions.expired)} />
                <StatTile label={t('admin.kpi.conversion')} value={pct(d.trialConversionRate, loc)} />
                <StatTile label={t('admin.kpi.churn')} value={pct(d.churn30d, loc)} />
              </TileGrid>
            </Section>
            <Section title={t('admin.sections.recurring')} note={t('admin.recurringNote')}>
              <TileGrid>
                <StatTile label={t('admin.kpi.mrr')} value={eur(d.recurring.mrrCents)} />
                <StatTile label={t('admin.kpi.arr')} value={eur(d.recurring.arrCents)} />
              </TileGrid>
            </Section>
            <Section title={t('admin.sections.cash')} note={t('admin.collectedNote')}>
              <TileGrid>
                <StatTile label={t('admin.kpi.collected30')} value={eur(d.collected.last30dCents)} />
                <StatTile label={t('admin.kpi.collectedAll')} value={eur(d.collected.allTimeCents)} />
              </TileGrid>
            </Section>
            <AppText variant="caption" tone="tertiary">
              {t(`admin.mode.${d.paymentsMode}`)}
            </AppText>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
