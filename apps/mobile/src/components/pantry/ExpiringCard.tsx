import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText, Button, Card, EmptyState, Icon, Skeleton } from '@/components/ui';
import { useInventory } from '@/lib/inventory';
import { formatQuantity } from '@/lib/lists';
import { useTheme } from '@/theme/theme';
import { ExpiryPill } from './BatchRow';

/** Home: what needs eating first (expired + expiring within the household's window), plus missing dates. */
export function ExpiringCard({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const inv = useInventory(householdId);

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Icon name="inventory" size={20} color={colors.brand} />
      <AppText variant="headline" style={{ flex: 1 }} accessibilityRole="header">
        {t('pantry.home.title')}
      </AppText>
      <Icon name="chevronRight" size={14} color={colors.textTertiary} />
    </View>
  );

  if (!inv.data) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          {header}
          <Skeleton height={44} />
        </View>
      </Card>
    );
  }
  const d = inv.data;
  if (!d.batches.length) {
    return (
      <Card>
        <EmptyState icon="inventory" title={t('pantry.home.title')} body={t('pantry.home.empty')} />
        <View style={{ alignItems: 'center' }}>
          <Button title={t('pantry.add')} icon="add" size="md" variant="secondary" fullWidth={false} onPress={() => router.push('/pantry/add' as never)} />
        </View>
      </Card>
    );
  }
  const urgent = d.batches.filter((b) => b.status === 'EXPIRED' || b.status === 'EXPIRING_TODAY' || b.status === 'EXPIRING_SOON');
  const shown = urgent.slice(0, 5);

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('pantry.home.title')}: ${urgent.length}`} onPress={() => router.push('/pantry' as never)}>
      {({ pressed }) => (
        <Card style={{ opacity: pressed ? 0.9 : 1 }}>
          <View style={{ gap: space.md }}>
            {header}
            {shown.length ? (
              <View style={{ gap: space.sm }}>
                {shown.map((b) => (
                  <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <AppText variant="subhead" numberOfLines={1} style={{ flex: 1 }}>
                      {b.name}
                      <AppText variant="footnote" tone="secondary">{`  ${formatQuantity(b.quantity, b.unit)}`}</AppText>
                    </AppText>
                    <ExpiryPill batch={b} />
                  </View>
                ))}
                {urgent.length > shown.length ? (
                  <AppText variant="footnote" tone="secondary">
                    +{urgent.length - shown.length}
                  </AppText>
                ) : null}
              </View>
            ) : (
              <AppText variant="subhead" tone="secondary">
                {t('pantry.home.allFresh', { count: d.expiringSoonDays })}
              </AppText>
            )}
            {d.counts.pendingDates ? (
              <Pressable accessibilityRole="button" onPress={() => router.push('/pantry?filter=PENDING' as never)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 32 }}>
                <Icon name="calendar" size={16} color={colors.warning} />
                <AppText variant="footnote" tone="warning">
                  {t('pantry.home.datesNeeded', { count: d.counts.pendingDates })}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </Card>
      )}
    </Pressable>
  );
}
