import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import type { AuthResponse } from '@freshhome/shared';
import { AppText, Button, Card, InlineAlert, ListGroup, ListRow, Screen, TextField } from '@/components/ui';
import { request } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { queryKeys } from '@/lib/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

/** Account security: TOTP two-step verification (mandatory for administrators). */
export default function Security() {
  const { t } = useTranslation();
  const { space, typography, colors } = useTheme();
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const acceptAuth = useSession((s) => s.acceptAuth);
  const [code, setCode] = useState('');

  const setup = useMutation({ mutationFn: () => request<{ secret: string; otpauthUri: string }>('/auth/2fa/setup', { method: 'POST' }) });
  const enable = useMutation({
    mutationFn: (c: string) => request<AuthResponse>('/auth/2fa/enable', { method: 'POST', body: { code: c } }),
    onSuccess: async (auth) => {
      haptic.success();
      await acceptAuth(auth);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
    },
    onError: () => haptic.error(),
  });

  const isAdmin = user?.platformRole !== 'USER';
  return (
    <Screen title={t('security.title')} keyboard>
      <ListGroup footer={isAdmin ? t('security.mfaRequiredAdmin') : undefined}>
        <ListRow icon="key" title={t('security.mfa')} value={user?.mfaEnabled ? t('security.mfaOn') : t('security.mfaOff')} />
      </ListGroup>
      {enable.isSuccess ? <InlineAlert tone="info" message={t('security.enabled')} /> : null}

      {!user?.mfaEnabled && !setup.data ? <Button title={t('security.start')} onPress={() => setup.mutate()} loading={setup.isPending} /> : null}
      {setup.error ? <InlineAlert message={errorMessage(t, setup.error)} /> : null}

      {!user?.mfaEnabled && setup.data ? (
        <Card>
          <View style={{ gap: space.md }}>
            <AppText variant="subhead">{t('security.setupIntro')}</AppText>
            <Button title={t('security.openApp')} variant="secondary" onPress={() => void Linking.openURL(setup.data.otpauthUri)} />
            <AppText variant="footnote" tone="secondary">
              {t('security.secretLabel')}
            </AppText>
            <AppText selectable style={[typography.callout, { fontFamily: 'monospace', letterSpacing: 1.5, color: colors.text }]}>
              {setup.data.secret.replace(/(.{4})/g, '$1 ').trim()}
            </AppText>
            <TextField
              label={t('mfa.code')}
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
              style={{ letterSpacing: 6 }}
            />
            {enable.error ? <InlineAlert message={errorMessage(t, enable.error)} /> : null}
            <Button title={t('security.enable')} disabled={code.length !== 6} loading={enable.isPending} onPress={() => enable.mutate(code)} />
          </View>
        </Card>
      ) : null}
      <Button title={t('common.done')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
