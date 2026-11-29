import { ActivityIndicator, Pressable, type PressableProps, StyleSheet, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  title: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'md' | 'lg';
  icon?: IconName;
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  title,
  variant = 'primary',
  size = 'lg',
  icon,
  loading,
  disabled,
  fullWidth = true,
  onPress,
  ...rest
}: ButtonProps) {
  const { colors, radius, touch, space } = useTheme();
  const isDisabled = disabled || loading;
  const palette = {
    primary: { bg: colors.accent, bgPressed: colors.accentStrong, fg: colors.onAccent, border: 'transparent' },
    secondary: { bg: colors.surface, bgPressed: colors.surfacePressed, fg: colors.text, border: colors.hairline },
    ghost: { bg: 'transparent', bgPressed: colors.surfaceMuted, fg: colors.accentStrong, border: 'transparent' },
    destructive: { bg: colors.dangerSoft, bgPressed: colors.dangerSoft, fg: colors.danger, border: 'transparent' },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      accessibilityLabel={title}
      disabled={isDisabled}
      onPress={(e) => {
        haptic.tap();
        onPress?.(e);
      }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: size === 'lg' ? touch.comfortable : touch.min,
          paddingHorizontal: size === 'lg' ? space.xl : space.lg,
          borderRadius: radius.md,
          backgroundColor: pressed ? palette.bgPressed : palette.bg,
          borderColor: palette.border,
          opacity: isDisabled ? 0.55 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
        },
      ]}
      {...rest}
    >
      <View style={[styles.row, { gap: space.sm }]}>
        {loading ? (
          <ActivityIndicator color={palette.fg} />
        ) : (
          <>
            {icon ? <Icon name={icon} size={19} color={palette.fg} weight="semibold" /> : null}
            <AppText variant="headline" style={{ color: palette.fg }} numberOfLines={1}>
              {title}
            </AppText>
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
