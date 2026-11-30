import { type PropsWithChildren, type ReactNode, useEffect } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  headerTop?: ReactNode;
  scroll?: boolean;
  /** Extra bottom padding for screens under the tab bar. */
  tabBarInset?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  keyboard?: boolean;
  /** Wider content column (admin/desktop). */
  wide?: boolean;
}

/** Standard screen: safe areas, warm background, a modest (not oversized) title, 16pt gutters. */
export function Screen({
  title,
  subtitle,
  headerRight,
  headerTop,
  scroll = true,
  tabBarInset,
  refreshing,
  onRefresh,
  keyboard,
  wide,
  children,
}: PropsWithChildren<ScreenProps>) {
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  // Tab screens are animated by the tab navigator (a shift between the two tabs); pages opened on top slide in here.
  const enter = useScreenEnter(!tabBarInset);

  const header =
    title || headerTop ? (
      <View style={{ gap: space.xs, marginBottom: space.lg }}>
        {headerTop}
        {title ? (
          // Wraps when the title and the action don't fit side by side (long Greek labels on a narrow phone):
          // the action moves under the title instead of running off the screen.
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.md, rowGap: space.md }}>
            <AppText variant="title1" accessibilityRole="header" style={{ flexShrink: 1 }}>
              {title}
            </AppText>
            {headerRight}
          </View>
        ) : null}
        {subtitle ? (
          <AppText variant="subhead" tone="secondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
    ) : null;

  const contentStyle = {
    paddingTop: insets.top + space.lg,
    paddingHorizontal: space.lg,
    paddingBottom: insets.bottom + (tabBarInset ? 96 : space.xxl),
    gap: space.xl,
    maxWidth: wide ? 1200 : 720,
    width: '100%' as const,
    alignSelf: 'center' as const,
  };

  const body = scroll ? (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={contentStyle}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentInsetAdjustmentBehavior="never"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.accent} /> : undefined}
    >
      {header}
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, backgroundColor: colors.background }, contentStyle]}>
      {header}
      {children}
    </View>
  );

  const animated = <Animated.View style={[{ flex: 1, backgroundColor: colors.background }, enter]}>{body}</Animated.View>;
  if (!keyboard) return animated;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {animated}
    </KeyboardAvoidingView>
  );
}

/**
 * Opening a page: it slides in from the right (24pt) while fading in, 240ms, like a native push.
 * It starts at 35% opacity rather than 0, so there is never a blank flash of the background
 * (most noticeable in dark mode). Runs once when the page opens; off with reduced motion.
 */
function useScreenEnter(enabled: boolean) {
  const reduced = useReducedMotion();
  const animate = enabled && !reduced;
  const progress = useSharedValue(animate ? 0 : 1);
  useEffect(() => {
    if (animate) progress.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [animate, progress]);
  return useAnimatedStyle(() => ({
    opacity: 0.35 + 0.65 * progress.value,
    transform: [{ translateX: (1 - progress.value) * 24 }],
  }));
}
