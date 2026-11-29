import type { BatchDto, StorageLocationDto } from '@freshhome/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { expiryLabel, locationLabel } from '@/lib/inventory';
import { formatQuantity } from '@/lib/lists';
import { useTheme } from '@/theme/theme';

/** Colour + text for a batch's expiry; colour is never the only signal (the label always says it). */
export function useExpiryTone(b: BatchDto) {
  const { colors } = useTheme();
  if (b.status === 'EXPIRED') return { fg: colors.danger, bg: colors.dangerSoft };
  if (b.status === 'EXPIRING_TODAY' || b.status === 'EXPIRING_SOON') return { fg: colors.warning, bg: colors.warningSoft };
  if (b.expirationPending) return { fg: colors.textSecondary, bg: colors.surfaceMuted };
  return { fg: colors.accentStrong, bg: colors.accentSoft };
}

export function ExpiryPill({ batch }: { batch: BatchDto }) {
  const { t } = useTranslation();
  const { radius } = useTheme();
  const tone = useExpiryTone(batch);
  return (
    <View style={{ backgroundColor: tone.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 0 }}>
      <AppText variant="caption" style={{ color: tone.fg, fontFamily: 'Inter_600SemiBold' }}>
        {expiryLabel(t, batch)}
      </AppText>
    </View>
  );
}

export function BatchRow({ batch, locations, onPress, expanded, showLocation = true }: { batch: BatchDto; locations: StorageLocationDto[]; onPress?: () => void; expanded?: boolean; showLocation?: boolean }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const loc = locations.find((l) => l.id === batch.storageLocationId);
  const meta = [formatQuantity(batch.quantity, batch.unit), showLocation ? locationLabel(t, loc) : null, batch.openedOn ? t('pantry.opened') : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: !!expanded }}
      accessibilityLabel={`${batch.name}, ${meta}, ${expiryLabel(t, batch)}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body" numberOfLines={1}>
          {batch.name}
        </AppText>
        <AppText variant="footnote" tone="secondary" numberOfLines={1}>
          {meta}
        </AppText>
      </View>
      <ExpiryPill batch={batch} />
      {onPress ? (
        <View style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}>
          <Icon name="chevronRight" size={14} color={colors.textTertiary} />
        </View>
      ) : null}
    </Pressable>
  );
}
