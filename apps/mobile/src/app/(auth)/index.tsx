import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppleSignInNotice } from '@/components/AppleSignInButton';
import { AppText, BrandMark, Button, Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/theme/theme';

export default function Welcome() {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const points: Array<{ icon: IconName; text: string }> = [
    { icon: 'calendar', text: t('auth.welcome.points.expiry') },
    { icon: 'list', text: t('auth.welcome.points.list') },
    { icon: 'inventory', text: t('auth.welcome.points.stock') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.xl }}>
      <View style={{ flex: 1, gap: space.xl }}>
        <View style={{ width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <BrandMark size={38} background={colors.accent} color={colors.onAccent} />
        </View>
        <View style={{ gap: space.sm }}>
          <AppText variant="title1" accessibilityRole="header">
            FreshHome
          </AppText>
          <AppText variant="title3" tone="secondary" style={{ fontFamily: 'Inter_400Regular', fontWeight: '400' }}>
            {t('auth.welcome.tagline')}
          </AppText>
        </View>
        <View style={{ gap: space.lg, marginTop: space.lg }}>
          {points.map((p) => (
            <View key={p.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={p.icon} size={18} color={colors.accentStrong} />
              </View>
              <AppText variant="callout" style={{ flex: 1 }}>
                {p.text}
              </AppText>
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: space.md }}>
        <Button title={t('auth.welcome.createAccount')} onPress={() => router.push('/sign-up')} />
        <Button title={t('auth.welcome.signIn')} variant="ghost" onPress={() => router.push('/sign-in')} />
        <AppleSignInNotice />
      </View>
    </View>
  );
}
