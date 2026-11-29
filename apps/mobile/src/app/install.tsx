import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppText, Button, Card, Icon, type IconName, InlineAlert, Screen } from '@/components/ui';
import { detectPlatform, promptInstall, usePwa } from '@/lib/pwa';
import { useTheme } from '@/theme/theme';

function Step({ n, text }: { n: number; text: string }) {
  const { colors, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="caption" tone="accent">
          {n}
        </AppText>
      </View>
      <AppText variant="subhead" style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

function Section({ icon, title, children, highlight }: { icon: IconName; title: string; children: React.ReactNode; highlight?: boolean }) {
  const { colors, space } = useTheme();
  return (
    <Card tone={highlight ? 'accent' : 'surface'}>
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <Icon name={icon} size={20} color={colors.accentStrong} />
          <AppText variant="headline">{title}</AppText>
        </View>
        {children}
      </View>
    </Card>
  );
}

/** Platform-specific installation guidance. iOS and Android genuinely differ; we do not pretend otherwise. */
export default function Install() {
  const { t } = useTranslation();
  const platform = detectPlatform();
  const { canPromptInstall, installed } = usePwa();
  const isIOS = platform === 'ios-safari' || platform === 'ios-other';

  return (
    <Screen title={t('pwa.installTitle')} subtitle={t('pwa.installBody')}>
      {installed ? <InlineAlert tone="info" message={t('pwa.installedNote')} /> : null}
      {canPromptInstall ? <Button title={t('pwa.installButton')} icon="install" onPress={() => void promptInstall()} /> : null}

      <Section icon="share" title={t('pwa.iosTitle')} highlight={isIOS}>
        {platform === 'ios-other' ? <InlineAlert tone="warning" message={t('pwa.iosOther')} /> : null}
        <Step n={1} text={t('pwa.iosStep1')} />
        <Step n={2} text={t('pwa.iosStep2')} />
        <Step n={3} text={t('pwa.iosStep3')} />
        <AppText variant="footnote" tone="secondary">
          {t('pwa.iosPush')}
        </AppText>
      </Section>

      <Section icon="more" title={t('pwa.androidTitle')} highlight={platform === 'android'}>
        <Step n={1} text={t('pwa.androidStep')} />
      </Section>

      <Section icon="install" title={t('pwa.desktopTitle')} highlight={platform === 'desktop-chromium' || platform === 'mac-safari'}>
        <Step n={1} text={t('pwa.desktopStep')} />
        {platform === 'firefox' ? <AppText variant="footnote" tone="secondary">{t('pwa.firefoxNote')}</AppText> : null}
      </Section>

      <Button title={t('common.done')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
