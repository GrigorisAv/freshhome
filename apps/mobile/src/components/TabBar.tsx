import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';
import { AppText, Avatar, Icon, type IconName } from './ui';

type TabKey = 'home' | 'lists' | 'nutrition' | 'spending' | 'more';
const TAB_META: Record<string, { icon: IconName; key: TabKey }> = {
  index: { icon: 'home', key: 'home' },
  lists: { icon: 'list', key: 'lists' },
  nutrition: { icon: 'nutrition', key: 'nutrition' },
  spending: { icon: 'wallet', key: 'spending' },
  more: { icon: 'grid', key: 'more' },
};

/**
 * One navigation component, two layouts:
 *  - phones/tablets: bottom bar, 5 destinations, labels always visible, 48pt targets;
 *  - wide screens (≥900px): a left sidebar — a desktop layout, not a stretched phone.
 */
export function TabBar({ state, navigateToTab, emitter, insets, wide }: BottomTabBarProps & { wide: boolean }) {
  const { t } = useTranslation();
  const { colors, space, radius, typography } = useTheme();
  const user = useSession((s) => s.user);

  const items = state.routes
    .filter((r) => TAB_META[r.name])
    .map((route) => {
      const meta = TAB_META[route.name]!;
      const focused = state.routes[state.index]?.key === route.key;
      const onPress = () => {
        const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (!focused && !event.defaultPrevented) {
          haptic.select();
          navigateToTab(route.key);
        }
      };
      return { route, meta, focused, onPress, label: t(`tabs.${meta.key}`) };
    });

  if (wide) {
    return (
      <View accessibilityRole="tablist" style={[styles.sidebar, { backgroundColor: colors.surface, borderRightColor: colors.hairline, paddingTop: insets.top + space.xl, paddingHorizontal: space.md }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, marginBottom: space.xl }}>
          <View style={{ width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="leaf" size={19} color="#FFFFFF" weight="semibold" />
          </View>
          <AppText variant="title3">FreshHome</AppText>
        </View>
        <View style={{ gap: space.xxs }}>
          {items.map(({ route, meta, focused, onPress, label }) => (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              onPress={onPress}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                minHeight: 44,
                paddingHorizontal: space.md,
                borderRadius: radius.md,
                backgroundColor: focused ? colors.accentSoft : pressed || hovered ? colors.surfaceMuted : 'transparent',
              })}
            >
              <Icon name={meta.icon} size={20} color={focused ? colors.accentStrong : colors.textSecondary} weight={focused ? 'semibold' : 'regular'} />
              <AppText variant={focused ? 'subheadStrong' : 'subhead'} style={{ color: focused ? colors.accentStrong : colors.text }}>
                {label}
              </AppText>
            </Pressable>
          ))}
        </View>
        <View style={{ flex: 1 }} />
        {user ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, marginBottom: insets.bottom + space.lg, borderTopWidth: 1, borderTopColor: colors.hairline, paddingTop: space.md }}>
            <Avatar name={user.displayName} size={32} />
            <View style={{ flex: 1 }}>
              <AppText variant="subheadStrong" numberOfLines={1}>
                {user.displayName}
              </AppText>
              <AppText variant="caption" tone="tertiary" numberOfLines={1}>
                {user.email}
              </AppText>
            </View>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.hairline, paddingBottom: Math.max(insets.bottom, space.sm), paddingHorizontal: 0 }]}
    >
      {items.map(({ route, meta, focused, onPress, label }) => {
        const tint = focused ? colors.accentStrong : colors.textSecondary;
        return (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.item, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={{ paddingHorizontal: 14, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: focused ? colors.accentSoft : 'transparent' }}>
              <Icon name={meta.icon} size={22} color={focused ? colors.brand : tint} weight={focused ? 'semibold' : 'regular'} />
            </View>
            <AppText style={[typography.caption, { color: tint, marginTop: 2, fontSize: 11, letterSpacing: -0.2 }]} maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              {label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-end', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', minHeight: 52 },
  sidebar: { width: 248, height: '100%', borderRightWidth: 1 },
});
