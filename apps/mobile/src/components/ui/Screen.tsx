import { useIsFocused } from 'expo-router';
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
  /** The screen shows the floating quick-add button: keep room so it never covers the last content. */
  fabInset?: boolean;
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
  fabInset,
  refreshing,
  onRefresh,
  keyboard,
  wide,
  children,
}: PropsWithChildren<ScreenProps>) {
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const enter = useScreenEnter();

  const header =
    title || headerTop ? (
      <View style={{ gap: space.xs, marginBottom: space.lg }}>
        {headerTop}
        {title ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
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
    // The quick-add button is 60pt tall and sits 16pt above the tab bar: keep it clear of the last card.
    paddingBottom: insets.bottom + Math.max(tabBarInset ? 96 : space.xxl, fabInset ? 16 + 60 + space.xl : 0),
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
 * Page transition: every time a screen comes into view (opened, or its tab is selected again)
 * the content fades in and rises 12pt over 260ms. Short and calm, so it never delays the user;
 * switched off when the device asks for reduced motion.
 */
function useScreenEnter() {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!focused) return;
    if (reduced) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
  }, [focused, reduced, progress]);
  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 12 }],
  }));
}
