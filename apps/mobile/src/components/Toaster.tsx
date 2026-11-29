import { useEffect } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useTheme } from '@/theme/theme';
import { WIDE_BREAKPOINT } from '@/theme/tokens';
import { AppText } from './ui';

interface Toast {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

interface ToastState {
  current: Toast | null;
  show: (t: Omit<Toast, 'id' | 'durationMs'> & { durationMs?: number }) => void;
  dismiss: () => void;
}

let seq = 0;
export const useToasts = create<ToastState>((set) => ({
  current: null,
  show: (t) => set({ current: { durationMs: t.actionLabel ? 6000 : 3500, ...t, id: ++seq } }),
  dismiss: () => set({ current: null }),
}));

/** Shorthand usable outside React components. */
export const toast = (t: Parameters<ToastState['show']>[0]) => useToasts.getState().show(t);

/**
 * One unobtrusive snackbar above the tab bar: confirmations, undo, and
 * "who changed what" messages from other household members.
 */
export function Toaster() {
  const { colors, radius, space, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  const current = useToasts((s) => s.current);
  const dismiss = useToasts((s) => s.dismiss);

  useEffect(() => {
    if (!current) return;
    const id = setTimeout(dismiss, current.durationMs);
    return () => clearTimeout(id);
  }, [current, dismiss]);

  if (!current) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + (wide ? 24 : 84), alignItems: 'center', paddingHorizontal: space.lg, zIndex: 60 }}>
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[
          { flexDirection: 'row', alignItems: 'center', gap: space.md, maxWidth: 520, width: '100%', backgroundColor: colors.text, borderRadius: radius.md, paddingVertical: space.md, paddingHorizontal: space.lg },
          elevation(2),
        ]}
      >
        <AppText variant="subhead" style={{ color: colors.background, flex: 1 }}>
          {current.message}
        </AppText>
        {current.actionLabel ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              current.onAction?.();
              dismiss();
            }}
            style={{ minHeight: 36, justifyContent: 'center' }}
          >
            <AppText variant="subheadStrong" style={{ color: colors.inverseAccent }}>
              {current.actionLabel}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
