import { Text, type TextProps } from 'react-native';
import { useTheme } from '@/theme/theme';
import type { TypographyVariant } from '@/theme/tokens';

export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'warning' | 'onAccent';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  tone?: TextTone;
  center?: boolean;
}

/** All visible text goes through here: consistent type scale, Dynamic Type with a sane cap. */
export function AppText({ variant = 'body', tone = 'primary', center, style, maxFontSizeMultiplier = 1.8, ...rest }: AppTextProps) {
  const { colors, typography } = useTheme();
  const color = {
    primary: colors.text,
    secondary: colors.textSecondary,
    tertiary: colors.textTertiary,
    accent: colors.accentStrong,
    danger: colors.danger,
    warning: colors.warning,
    onAccent: colors.onAccent,
  }[tone];
  return (
    <Text
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[typography[variant], { color }, center && { textAlign: 'center' }, style]}
      {...rest}
    />
  );
}
