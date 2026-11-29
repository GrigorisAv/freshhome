import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { AppText, Button, Card, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { householdApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

export default function Invite() {
  const { t } = useTranslation();
  const { space, typography, colors } = useTheme();
  const { household } = useActiveHousehold();
  const invite = useMutation({ mutationFn: (id: string) => householdApi.invite(id) });

  useEffect(() => {
    if (household && household.role === 'OWNER' && invite.isIdle) invite.mutate(household.id);
  }, [household, invite]);

  return (
    <Screen title={t('profile.inviteTitle')} subtitle={t('profile.inviteBody')}>
      {household?.role !== 'OWNER' ? <InlineAlert tone="info" message={t('profile.onlyOwnerInvites')} /> : null}
      {invite.error ? <InlineAlert message={errorMessage(t, invite.error)} /> : null}
      {household?.role === 'OWNER' ? (
        <Card>
          <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
            {invite.data ? (
              <>
                <AppText
                  selectable
                  accessibilityLabel={invite.data.code.split('').join(' ')}
                  style={[typography.numeric, { letterSpacing: 4, color: colors.text }]}
                >
                  {invite.data.code}
                </AppText>
                <AppText variant="footnote" tone="secondary">
                  {t('profile.inviteExpires', { date: formatDateTime(invite.data.expiresAt, household.timezone) })}
                </AppText>
              </>
            ) : (
              <>
                <Skeleton width={220} height={40} />
                <Skeleton width={140} height={14} />
              </>
            )}
          </View>
        </Card>
      ) : null}
      {invite.data ? (
        <Button
          title={t('common.share')}
          icon="share"
          onPress={() =>
            void Share.share({ message: t('profile.inviteShareMessage', { code: invite.data.code, link: invite.data.link }) })
          }
        />
      ) : null}
      {invite.error && household ? <Button title={t('common.retry')} variant="secondary" onPress={() => invite.mutate(household.id)} /> : null}
      <Button title={t('common.done')} variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
