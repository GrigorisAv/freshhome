import { LEGAL_VERSIONS } from '@freshhome/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppText, Button, Card, InlineAlert, Screen } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { fillLegal, isLegalDoc, LEGAL_DOCS, legalDocument, useLegalInfo } from '@/lib/legal';
import { useTheme } from '@/theme/theme';

/** Terms / Privacy / Device storage. Public: reachable before signing up and from Περισσότερα. */
export default function LegalPage() {
  const { t, i18n } = useTranslation();
  const { colors, space } = useTheme();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const info = useLegalInfo();
  if (!isLegalDoc(doc)) {
    return (
      <Screen title={t('legal.title')}>
        <InlineAlert message={t('legal.notFound')} />
      </Screen>
    );
  }
  const d = legalDocument(doc, i18n.language);
  const op = info.data?.operator;
  const date = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${LEGAL_VERSIONS[doc]}T00:00:00Z`));

  return (
    <Screen title={d.title} subtitle={t('legal.effective', { date })}>
      <AppText variant="subhead">{fillLegal(d.intro, op)}</AppText>
      {d.sections.map((s) => (
        <View key={s.title} style={{ gap: space.sm }}>
          <AppText variant="headline" accessibilityRole="header">
            {s.title}
          </AppText>
          {s.body.map((p, i) =>
            p.startsWith('• ') ? (
              <View key={i} style={{ flexDirection: 'row', gap: space.sm, paddingLeft: space.xs }}>
                <AppText variant="subhead" style={{ color: colors.accentStrong }}>
                  •
                </AppText>
                <AppText variant="subhead" style={{ flex: 1 }}>
                  {fillLegal(p.slice(2), op)}
                </AppText>
              </View>
            ) : (
              <AppText key={i} variant="subhead">
                {fillLegal(p, op)}
              </AppText>
            ),
          )}
        </View>
      ))}
      <Card tone="muted">
        <View style={{ gap: space.sm }}>
          {LEGAL_DOCS.filter((x) => x !== doc).map((x) => (
            <AppText key={x} variant="subheadStrong" tone="accent" accessibilityRole="link" onPress={() => router.replace(`/legal/${x}` as never)}>
              {legalDocument(x, i18n.language).title}
            </AppText>
          ))}
        </View>
      </Card>
      <Button title={t('common.done')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
