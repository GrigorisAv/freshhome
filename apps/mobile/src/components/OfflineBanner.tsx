import { useTranslation } from 'react-i18next';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { outbox, useSync } from '@/lib/offline';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';
import { WIDE_BREAKPOINT } from '@/theme/tokens';
import { AppText, Icon } from './ui';

/**
 * Small status pill: shown only when offline or while changes wait to be sent.
 * Bottom-left, clear of the quick-add button, so it never covers titles or the
 * supermarket-mode header.
 */
export function OfflineBanner() {
  const { t } = useTranslation();
  const { colors, space, radius, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  const { online, pending, syncing } = useSync();
  const signedIn = useSession((s) => s.status === 'signedIn');
  if (!signedIn || (online && pending === 0)) return null;

  const text = !online
    ? pending
      ? `${t('offline.banner')} ${t('offline.pending', { count: pending })}`
      : t('offline.banner')
    : syncing
      ? t('offline.syncing')
      : t('offline.pending', { count: pending });

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        {
          position: 'absolute',
          left: space.lg,
          right: wide ? undefined : 96,
          bottom: insets.bottom + (wide ? 24 : 84),
          maxWidth: 480,
          zIndex: 40,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingVertical: space.sm,
          paddingHorizontal: space.md,
          borderRadius: radius.md,
          backgroundColor: online ? colors.surface : colors.warningSoft,
          borderWidth: 1,
          borderColor: online ? colors.hairline : colors.warning,
        },
        elevation(2),
      ]}
    >
      <Icon name={online ? 'sync' : 'offline'} size={18} color={online ? colors.accentStrong : colors.warning} />
      <AppText variant="footnote" style={{ flex: 1, color: online ? colors.text : colors.warning }}>
        {text}
      </AppText>
      {online && pending > 0 && !syncing ? (
        <Pressable accessibilityRole="button" onPress={() => void outbox.flush()} hitSlop={8} style={{ minHeight: 32, justifyContent: 'center' }}>
          <AppText variant="footnote" tone="accent" style={{ fontFamily: 'Inter_600SemiBold' }}>
            {t('offline.syncNow')}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
