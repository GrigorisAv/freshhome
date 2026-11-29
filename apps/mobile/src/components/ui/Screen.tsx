import type { PropsWithChildren, ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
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

  if (!keyboard) return body;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {body}
    </KeyboardAvoidingView>
  );
}
