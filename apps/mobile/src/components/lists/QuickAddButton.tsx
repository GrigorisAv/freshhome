import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';

/**
 * Quick-add: opens the main list with the add field focused.
 * It sits in the screen header (next to the title), not floating over the page, so it
 * can never cover a card while the page scrolls. 48pt round target, the brand's accent colour.
 */
export function QuickAddButton({ listId }: { listId: string | undefined }) {
  const { t } = useTranslation();
  const { colors, elevation } = useTheme();
  if (!listId) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('lists.quickAdd')}
      hitSlop={6}
      onPress={() => {
        haptic.tap();
        router.push(`/list/${listId}?add=1` as never);
      }}
      style={({ pressed }) => [
        {
          width: 48,
          height: 48,
          borderRadius: 24,
          flexShrink: 0,
          backgroundColor: pressed ? colors.accentStrong : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
        elevation(1),
      ]}
    >
      <Icon name="add" size={26} color={colors.onAccent} weight="semibold" />
    </Pressable>
  );
}
