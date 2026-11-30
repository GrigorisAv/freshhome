import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';
import { WIDE_BREAKPOINT } from '@/theme/tokens';

/**
 * Prominent quick-add: opens the main list with the add field focused. Thumb-reachable, bottom-right.
 * It lives inside the tab screen, which already ends at the tab bar, so it sits 16pt above it
 * (the screen passes `fabInset` to keep its last card clear of the button).
 */
export function QuickAddFab({ listId }: { listId: string | undefined }) {
  const { t } = useTranslation();
  const { colors, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  if (!listId) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('lists.quickAdd')}
      onPress={() => {
        haptic.tap();
        router.push(`/list/${listId}?add=1` as never);
      }}
      style={({ pressed }) => [
        {
          position: 'absolute',
          right: 20,
          // Phone: the scene ends at the bottom tab bar (which owns the safe area). Wide: the tab bar is a sidebar.
          bottom: wide ? insets.bottom + 28 : 16,
          width: 60,
          height: 60,
          borderRadius: 30,
          backgroundColor: pressed ? colors.accentStrong : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pressed ? 0.96 : 1 }],
        },
        elevation(2),
      ]}
    >
      <Icon name="add" size={28} color={colors.onAccent} weight="semibold" />
    </Pressable>
  );
}
