import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { AppText } from './ui';

/**
 * Sign in with Apple needs (1) an Apple Developer team with the capability enabled,
 * (2) the expo-apple-authentication native module in a development build, and
 * (3) APPLE_BUNDLE_ID on the server (POST /auth/apple is implemented and tested).
 * Until (1) and (2) exist we show an honest note instead of a button that cannot work.
 * See docs/DEVELOPMENT_SETUP.md §Sign in with Apple.
 */
export function AppleSignInNotice() {
  const { t } = useTranslation();
  if (Platform.OS !== 'ios') return null;
  return (
    <AppText variant="footnote" tone="tertiary" center>
      {t('auth.appleUnavailable')}
    </AppText>
  );
}
