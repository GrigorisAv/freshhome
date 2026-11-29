import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyUpdate, usePwa } from '@/lib/pwa';
import { useTheme } from '@/theme/theme';
import { AppText, Icon } from './ui';

/**
 * Unobtrusive "new version" toast. Never reloads on its own, so an active shopping
 * session (and any unsynced change) is not interrupted; the user picks the moment.
 */
export function UpdateBanner() {
  const { t } = useTranslation();
  const { colors, space, radius, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const updateAvailable = usePwa((s) => s.updateAvailable);
  const [dismissed, setDismissed] = useState(false);
  if (Platform.OS !== 'web' || !updateAvailable || dismissed) return null;
  return (
    <View
      accessibilityRole="alert"
      style={[
        {
          position: 'absolute',
          left: space.lg,
          right: space.lg,
          top: insets.top + space.sm,
          zIndex: 50,
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          padding: space.md,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          borderWidth: 1,
          borderColor: colors.hairline,
          maxWidth: 520,
          alignSelf: 'center',
        },
        elevation(2),
      ]}
    >
      <Icon name="sparkles" size={20} color={colors.accentStrong} />
      <AppText variant="subhead" style={{ flex: 1 }}>
        {t('pwa.updateTitle')}
      </AppText>
      <Pressable accessibilityRole="button" onPress={() => setDismissed(true)} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="subhead" tone="secondary">
          {t('pwa.later')}
        </AppText>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={applyUpdate} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="subheadStrong" tone="accent">
          {t('pwa.updateAction')}
        </AppText>
      </Pressable>
    </View>
  );
}
