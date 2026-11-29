import { LEGAL_VERSIONS } from '@freshhome/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch, View } from 'react-native';
import { AppText, Button, Card, InlineAlert, Screen } from '@/components/ui';
import { request } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { legalDocument } from '@/lib/legal';
import { queryKeys } from '@/lib/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

/** Shown when the published Terms are newer than what this user accepted (or they never accepted, e.g. admin-created accounts). */
export default function AcceptLegal() {
  const { t, i18n } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const setUser = useSession((s) => s.setUser);
  const signOut = useSession((s) => s.signOut);
  const [agree, setAgree] = useState(false);
  const accept = useMutation({
    mutationFn: () => request<{ termsAcceptedVersion: string }>('/me/legal/accept', { method: 'POST', body: { termsVersion: LEGAL_VERSIONS.terms, privacyVersion: LEGAL_VERSIONS.privacy } }),
    onSuccess: async (r) => {
      if (user) setUser({ ...user, termsAcceptedVersion: r.termsAcceptedVersion });
      await qc.invalidateQueries({ queryKey: queryKeys.me });
      router.replace('/');
    },
  });
  const first = !user?.termsAcceptedVersion;

  return (
    <Screen title={first ? t('legal.acceptTitleFirst') : t('legal.acceptTitleUpdated')} subtitle={first ? t('legal.acceptBodyFirst') : t('legal.acceptBodyUpdated')}>
      <Card>
        <View style={{ gap: space.md }}>
          {(['terms', 'privacy', 'storage'] as const).map((d) => (
            <AppText key={d} variant="subheadStrong" tone="accent" accessibilityRole="link" onPress={() => router.push(`/legal/${d}` as never)}>
              {legalDocument(d, i18n.language).title}
            </AppText>
          ))}
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
        <Switch accessibilityLabel={t('legal.agree')} value={agree} onValueChange={setAgree} trackColor={{ true: colors.accent, false: colors.surfaceMuted }} thumbColor={colors.surface} />
        <AppText variant="subhead" style={{ flex: 1 }}>
          {t('legal.agree')}
        </AppText>
      </View>
      {accept.error ? <InlineAlert message={errorMessage(t, accept.error)} /> : null}
      <Button title={t('legal.accept')} disabled={!agree} loading={accept.isPending} onPress={() => accept.mutate()} />
      <AppText variant="footnote" tone="secondary" center>
        {t('legal.declineHint')}
      </AppText>
      <Button title={t('profile.signOut')} variant="ghost" onPress={() => void signOut().then(() => qc.clear())} />
    </Screen>
  );
}
