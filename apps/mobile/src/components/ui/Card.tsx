import type { PropsWithChildren } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/theme';

export function Card({
  children,
  style,
  tone = 'surface',
  padded = true,
}: PropsWithChildren<{ style?: ViewStyle; tone?: 'surface' | 'accent' | 'warning' | 'danger' | 'muted'; padded?: boolean }>) {
  const { colors, radius, space, elevation } = useTheme();
  const bg = {
    surface: colors.surface,
    accent: colors.accentSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    muted: colors.surfaceMuted,
  }[tone];
  return (
    <View
      style={[
        {
          backgroundColor: bg,
          borderRadius: radius.lg,
          padding: padded ? space.lg : 0,
          borderWidth: tone === 'surface' ? StyleSheet.hairlineWidth : 0,
          borderColor: colors.hairline,
        },
        tone === 'surface' ? elevation(1) : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}
