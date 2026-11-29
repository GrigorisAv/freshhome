import type { ListItemDto } from '@freshhome/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { formatQuantity } from '@/lib/lists';
import { useTheme } from '@/theme/theme';

/**
 * One list item. The check target is the whole left area (≥48pt, 64pt in supermarket
 * mode); tapping the text opens the editor. Purchased items are dimmed and struck through.
 */
export function ItemRow({
  item,
  onToggle,
  onPress,
  large,
  readOnly,
  showAuthor,
}: {
  item: ListItemDto;
  onToggle: () => void;
  onPress?: () => void;
  large?: boolean;
  readOnly?: boolean;
  showAuthor?: boolean;
}) {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const done = item.state === 'PURCHASED';
  const price = item.actualPriceCents ?? item.estimatedPriceCents;
  const size = large ? 30 : 24;
  const meta = [
    formatQuantity(item.quantity, item.unit),
    price != null ? `${item.actualPriceCents == null ? '≈ ' : ''}${formatCurrency(Math.round(price * item.quantity), 'EUR')}` : null,
    item.note,
    showAuthor && done && item.purchasedBy ? t('lists.boughtBy', { name: item.purchasedBy.displayName.split(' ')[0] }) : null,
    showAuthor && !done && item.addedBy ? t('lists.addedBy', { name: item.addedBy.displayName.split(' ')[0] }) : null,
  ].filter(Boolean);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: large ? 72 : 56 }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done, disabled: readOnly }}
        accessibilityLabel={item.name}
        disabled={readOnly}
        onPress={onToggle}
        hitSlop={6}
        style={{ paddingHorizontal: large ? space.lg : space.md, minHeight: large ? 72 : 56, justifyContent: 'center' }}
      >
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 2,
            borderColor: done ? colors.accent : colors.textTertiary,
            backgroundColor: done ? colors.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {done ? <Icon name="checkSmall" size={large ? 18 : 14} color={colors.onAccent} weight="bold" /> : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => ({ flex: 1, paddingVertical: space.sm, paddingRight: space.lg, borderRadius: radius.sm, opacity: pressed ? 0.6 : 1 })}
      >
        <AppText
          variant={large ? 'title3' : 'body'}
          style={done ? { color: colors.textTertiary, textDecorationLine: 'line-through' } : undefined}
          numberOfLines={2}
        >
          {item.name}
        </AppText>
        {meta.length ? (
          <AppText variant={large ? 'subhead' : 'footnote'} tone="secondary" numberOfLines={1}>
            {meta.join(' · ')}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}
