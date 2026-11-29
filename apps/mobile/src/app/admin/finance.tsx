import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Badge, BarChart, Chip, fmtDate, KV, Section, StatTile, TileGrid } from '@/components/admin/AdminKit';
import { AppText, Card, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { useTheme } from '@/theme/theme';

export default function AdminFinance() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const q = useQuery({ queryKey: ['admin', 'finance'], queryFn: adminApi.finance });
  const d = q.data;
  const loc = intlLocale();
  const monthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    return new Intl.DateTimeFormat(loc, { month: 'short', year: '2-digit' }).format(new Date(Date.UTC(y!, (m ?? 1) - 1, 15)));
  };

  return (
    <Screen wide title={t('admin.nav.finance')} subtitle={t('admin.finance.note')} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={300} /> : null}
      {d ? (
        <>
          <Section title={t('admin.finance.stripe')} right={<Badge label={t(`admin.mode.${d.mode}`)} tone={d.mode === 'live' ? 'accent' : d.mode === 'test' ? 'info' : 'warning'} />}>
            {!d.stripe.configured ? <InlineAlert tone="warning" message={t('admin.finance.notConfigured')} /> : null}
            {d.stripe.error ? <InlineAlert tone="warning" message={t('admin.finance.unreachable')} /> : null}
            {d.stripe.available ? (
              <TileGrid>
                {d.stripe.available.map((b) => (
                  <StatTile key={`a${b.currency}`} label={`${t('admin.finance.available')} (${b.currency})`} value={formatCurrency(b.amountCents, b.currency)} />
                ))}
                {d.stripe.pending?.map((b) => (
                  <StatTile key={`p${b.currency}`} label={`${t('admin.finance.pending')} (${b.currency})`} value={formatCurrency(b.amountCents, b.currency)} />
                ))}
              </TileGrid>
            ) : null}
            {d.stripe.configured && !d.stripe.error ? (
              <Card>
                <KV k={t('admin.finance.payouts')} v={d.stripe.payoutsEnabled ? t('admin.finance.payoutsOn') : t('admin.finance.payoutsOff')} />
                <KV
                  k={t('admin.finance.payoutAccount')}
                  v={
                    d.stripe.payoutAccount
                      ? `${d.stripe.payoutAccount.bankName ?? ''} •••• ${d.stripe.payoutAccount.last4 ?? ''} ${d.stripe.payoutAccount.currency ?? ''}`.trim()
                      : t('admin.finance.noPayoutAccount')
                  }
                />
                <AppText variant="footnote" tone="secondary" style={{ marginTop: space.xs }}>
                  {t('admin.finance.changeInStripe')}
                </AppText>
              </Card>
            ) : null}
            <View style={{ flexDirection: 'row' }}>
              <Chip label={t('admin.finance.openDashboard')} selected={false} onPress={() => void Linking.openURL(d.dashboardUrl)} />
            </View>
          </Section>

          <Section title={t('admin.finance.monthly')}>
            <Card>
              {d.local.monthly.length === 0 ? (
                <AppText variant="subhead" tone="secondary">
                  {t('admin.finance.monthlyEmpty')}
                </AppText>
              ) : (
                <BarChart
                  tableHeaders={[t('admin.finance.month'), t('admin.finance.net')]}
                  data={[...d.local.monthly].reverse().map((m) => {
                    const net = m.grossCents - m.refundedCents;
                    return { key: m.month, label: monthLabel(m.month), value: net, display: formatCurrency(net, 'EUR') };
                  })}
                />
              )}
            </Card>
          </Section>

          <Section title={t('admin.finance.byStatus')}>
            <Card>
              {d.local.byStatus.length === 0 ? <AppText variant="subhead" tone="secondary">{t('admin.finance.monthlyEmpty')}</AppText> : null}
              {d.local.byStatus.map((s) => (
                <KV
                  key={s.status}
                  k={`${t(`admin.finance.paymentStatus.${s.status as 'PAID'}`)} (${s.count})`}
                  v={`${t('admin.finance.gross')} ${formatCurrency(s.grossCents, 'EUR')} · ${t('admin.finance.refunded')} ${formatCurrency(s.refundedCents, 'EUR')}${s.taxCents ? ` · ${t('admin.finance.tax')} ${formatCurrency(s.taxCents, 'EUR')}` : ''}`}
                />
              ))}
            </Card>
          </Section>

          <Section title={t('admin.finance.latestPayouts')}>
            <Card>
              {(d.stripe.latestPayouts ?? d.local.payouts).length === 0 ? (
                <AppText variant="subhead" tone="secondary">
                  {t('admin.finance.noPayouts')}
                </AppText>
              ) : null}
              {(d.stripe.latestPayouts ?? d.local.payouts).map((p) => (
                <View key={p.id} style={{ paddingVertical: space.xs, gap: 2 }}>
                  <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                    <AppText variant="subheadStrong" style={{ flex: 1 }}>
                      {formatCurrency(p.amountCents, p.currency)}
                    </AppText>
                    <Badge label={p.status} tone={p.status === 'paid' ? 'accent' : p.status === 'failed' || p.status === 'canceled' ? 'danger' : 'neutral'} />
                  </View>
                  <AppText variant="caption" tone="tertiary">
                    {p.arrivalDate ? t('admin.finance.arrives', { date: fmtDate(p.arrivalDate) }) : ''}
                    {p.failureMessage ? ` · ${p.failureMessage}` : ''}
                  </AppText>
                </View>
              ))}
            </Card>
          </Section>
        </>
      ) : null}
    </Screen>
  );
}
