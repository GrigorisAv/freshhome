import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { type ChainComparisonDto, formatDisplayDate, type IsoDate, type PriceLineDto } from '@freshhome/shared';
import { Badge } from '@/components/admin/AdminKit';
import { AppText, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { listsApi } from '@/lib/lists';
import { useTheme } from '@/theme/theme';

/**
 * Which supermarket chain is cheapest for this list. Each chain shows its total, how many items
 * are the same product, a similar product (substitute) or missing, and every line on tap.
 */
export default function PriceComparison() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { space } = useTheme();
  const q = useQuery({ queryKey: ['price-comparison', id], queryFn: () => listsApi.priceComparison(id!), enabled: !!id, staleTime: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const c = q.data;
  const eur = (cents: number) => formatCurrency(cents, 'EUR');

  if (q.isLoading) {
    return (
      <Screen title={t('lists.prices.title')}>
        <Skeleton height={140} />
        <Skeleton height={72} />
        <Skeleton height={72} />
      </Screen>
    );
  }
  if (q.error || !c) {
    return (
      <Screen title={t('lists.prices.title')}>
        <InlineAlert tone="danger" message={errorMessage(t, q.error)} />
      </Screen>
    );
  }
  if (c.noData || c.comparedItems === 0) {
    const empty = c.noData ? 'noData' : c.notInCatalogue.length ? 'nothing' : null;
    return (
      <Screen title={t('lists.prices.title')}>
        <Card>
          {empty ? (
            <EmptyState icon="cart" title={t(`lists.prices.${empty}Title`)} body={t(`lists.prices.${empty}Body`)} />
          ) : (
            <EmptyState icon="list" title={t('lists.prices.title')} body={t('lists.prices.emptyList')} />
          )}
        </Card>
      </Screen>
    );
  }

  const cheapest = c.chains.find((x) => x.chainCode === c.cheapestChainCode) ?? null;
  const ranked = (x: ChainComparisonDto) => c.comparedItems > 0 && x.missing * 2 <= c.comparedItems;

  return (
    <Screen title={t('lists.prices.title')} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {cheapest ? (
        <Card tone="accent">
          <View style={{ gap: space.xs }}>
            <AppText variant="overline" tone="secondary">
              {t('lists.prices.cheapest')}
            </AppText>
            <AppText variant="title2">{cheapest.chainName}</AppText>
            <AppText variant="title1">{eur(cheapest.comparableCents)}</AppText>
            <AppText variant="subhead" tone="secondary">
              {t('lists.prices.forItems', { count: c.comparedItems })}
            </AppText>
            {c.savingsCents > 0 ? (
              <AppText variant="headline" style={{ marginTop: space.xs }}>
                {t('lists.prices.savings', { amount: eur(c.savingsCents) })}
              </AppText>
            ) : null}
          </View>
        </Card>
      ) : null}

      <View style={{ gap: space.sm }}>
        {c.chains.map((chain, index) => (
          <ChainCard
            key={chain.chainCode}
            chain={chain}
            rank={ranked(chain) ? index + 1 : null}
            cheapest={chain.chainCode === c.cheapestChainCode}
            expanded={open === chain.chainCode}
            onToggle={() => setOpen((v) => (v === chain.chainCode ? null : chain.chainCode))}
          />
        ))}
      </View>

      {c.chains.some((x) => x.missing > 0) ? (
        <AppText variant="footnote" tone="secondary">
          {t('lists.prices.estimateNote')}
        </AppText>
      ) : null}

      {c.notInCatalogue.length ? (
        <Card tone="muted">
          <View style={{ gap: space.xs }}>
            <AppText variant="headline">{t('lists.prices.notFoundTitle')}</AppText>
            <AppText variant="subhead">{c.notInCatalogue.map((i) => i.itemName).join(', ')}</AppText>
            <AppText variant="footnote" tone="secondary">
              {t('lists.prices.notFoundBody')}
            </AppText>
          </View>
        </Card>
      ) : null}

      {c.attribution || c.pricesAsOf ? (
        <AppText variant="caption" tone="tertiary">
          {t('lists.prices.source', { source: c.attribution ?? '—', date: c.pricesAsOf ? formatDisplayDate(c.pricesAsOf as IsoDate) : '—' })}
        </AppText>
      ) : null}
    </Screen>
  );
}

function ChainCard({ chain, rank, cheapest, expanded, onToggle }: { chain: ChainComparisonDto; rank: number | null; cheapest: boolean; expanded: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  return (
    <Card padded={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${chain.chainName}, ${formatCurrency(chain.comparableCents, 'EUR')}`}
        onPress={onToggle}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 64 }}
      >
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: cheapest ? colors.accent : colors.surfaceMuted,
          }}
        >
          <AppText variant="headline" style={{ color: cheapest ? colors.onAccent : colors.textSecondary }}>
            {rank ?? '–'}
          </AppText>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="headline">{chain.chainName}</AppText>
          <AppText variant="footnote" tone="secondary">
            {rank ? t('lists.prices.counts', { exact: chain.exact, subs: chain.substitutes, missing: chain.missing }) : t('lists.prices.incomplete')}
          </AppText>
        </View>
        <AppText variant="headline">{formatCurrency(chain.comparableCents, 'EUR')}</AppText>
        <View style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}>
          <Icon name="chevronRight" size={16} color={colors.textSecondary} />
        </View>
      </Pressable>
      {expanded ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.hairline }}>
          {chain.lines.map((l) => (
            <Line key={l.itemId} line={l} />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function Line({ line }: { line: PriceLineDto }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const eur = (cents: number) => formatCurrency(cents, 'EUR');
  const badge =
    line.status === 'EXACT' ? <Badge label={t('lists.prices.exact')} tone="accent" /> : line.status === 'SUBSTITUTE' ? <Badge label={t('lists.prices.substitute')} tone="warning" /> : <Badge label={t('lists.prices.missing')} tone="danger" />;
  return (
    <View style={{ flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="subhead">{line.itemName}</AppText>
        {line.product ? (
          <AppText variant="footnote" tone="secondary">
            {/* Brand and size only when the product name doesn't already say them. */}
            {[
              line.product.name,
              line.product.brand && !line.product.name.toUpperCase().includes(line.product.brand.toUpperCase()) ? line.product.brand : null,
              line.product.size && !/\d/.test(line.product.name) ? line.product.size : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row' }}>{badge}</View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {line.status === 'MISSING' ? (
          <AppText variant="footnote" tone="tertiary">
            {line.lineCents !== null ? t('lists.prices.estimate', { amount: eur(line.lineCents) }) : '—'}
          </AppText>
        ) : (
          <>
            <AppText variant="subhead">
              {line.approximate ? `${t('lists.prices.approx')} ` : ''}
              {eur(line.lineCents ?? 0)}
            </AppText>
            {line.unitPriceCents !== null && line.unitPriceCents !== line.lineCents ? (
              <AppText variant="caption" tone="tertiary">
                {t('lists.prices.perPack', { amount: eur(line.unitPriceCents) })}
              </AppText>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}
