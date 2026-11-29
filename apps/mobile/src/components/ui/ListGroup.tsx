import { Children, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { overlineCase } from '@/lib/text';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

/** iOS-style inset grouped section. */
export function ListGroup({ title, footer, children }: PropsWithChildren<{ title?: string; footer?: string }>) {
  const { colors, radius, space, elevation } = useTheme();
  const items = Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: space.sm }}>
      {title ? (
        <AppText variant="overline" tone="secondary" style={{ marginLeft: space.lg }} accessibilityRole="header" accessibilityLabel={title}>
          {overlineCase(title)}
        </AppText>
      ) : null}
      <View
        style={[
          {
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.hairline,
          },
          elevation(1),
        ]}
      >
        {items.map((child, i) => (
          <View key={i}>
            {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: 56 }} /> : null}
            {child}
          </View>
        ))}
      </View>
      {footer ? (
        <AppText variant="footnote" tone="secondary" style={{ marginHorizontal: space.lg }}>
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

export interface ListRowProps {
  icon?: IconName;
  iconTone?: 'accent' | 'danger' | 'neutral' | 'info';
  title: string;
  subtitle?: string;
  value?: string;
  right?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  chevron?: boolean;
  accessibilityHint?: string;
}

export function ListRow({ icon, iconTone = 'accent', title, subtitle, value, right, onPress, destructive, chevron, accessibilityHint }: ListRowProps) {
  const { colors, space, radius, touch } = useTheme();
  const tint = destructive
    ? { fg: colors.danger, bg: colors.dangerSoft }
    : { accent: { fg: colors.accentStrong, bg: colors.accentSoft }, danger: { fg: colors.danger, bg: colors.dangerSoft }, info: { fg: colors.info, bg: colors.infoSoft }, neutral: { fg: colors.textSecondary, bg: colors.surfaceMuted } }[iconTone];

  const content = (
    <View style={[styles.row, { minHeight: touch.comfortable, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md }]}>
      {icon ? (
        <View style={[styles.iconWrap, { backgroundColor: tint.bg, borderRadius: radius.sm }]}>
          <Icon name={icon} size={17} color={tint.fg} weight="medium" />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: "45%", gap: 2 }}>
        <AppText variant="body" style={destructive ? { color: colors.danger } : undefined}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="footnote" tone="secondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="body" tone="secondary" numberOfLines={1} style={{ flexShrink: 1, maxWidth: "50%", textAlign: "right" }}>
          {value}
        </AppText>
      ) : null}
      {right}
      {chevron || (onPress && !right && !destructive) ? <Icon name="chevronRight" size={14} color={colors.textTertiary} weight="semibold" /> : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${title}, ${value}` : title}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  iconWrap: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
});
