import type { EntitlementDto } from '@freshhome/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { householdApi } from '@/lib/api';
import { confirmAction } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/queries';
import { useTheme } from '@/theme/theme';
import { toast } from './Toaster';
import { AppText, Button, Card, Icon } from './ui';

/**
 * For members whose family lost its Family plan: says what happened, that nothing was
 * deleted, and what they can do — wait, leave the household, or start their own plan.
 */
export function PausedFamilyCard({ paused }: { paused: NonNullable<EntitlementDto['pausedHouseholds']> }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const leave = useMutation({
    mutationFn: (id: string) => householdApi.leave(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me });
      toast({ message: t('downgrade.left') });
    },
    onError: (e) => toast({ message: errorMessage(t, e) }),
  });
  return (
    <>
      {paused.map((h) => (
        <Card key={h.householdId} tone="warning">
          <View style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
              <Icon name="group" size={22} color={colors.warning} />
              <AppText variant="headline" style={{ flex: 1 }}>
                {t('downgrade.pausedTitle', { household: h.householdName })}
              </AppText>
            </View>
            <AppText variant="subhead">{t('downgrade.pausedBody', { owner: h.ownerName })}</AppText>
            <View style={{ flexDirection: 'row' }}>
              <Button
                title={t('downgrade.leave')}
                size="md"
                variant="ghost"
                fullWidth={false}
                loading={leave.isPending}
                onPress={async () => {
                  const ok = await confirmAction({ title: t('downgrade.leaveConfirmTitle', { household: h.householdName }), message: t('downgrade.leaveConfirmBody'), confirm: t('downgrade.leave'), cancel: t('downgrade.cancel'), destructive: true });
                  if (ok) leave.mutate(h.householdId);
                }}
              />
            </View>
          </View>
        </Card>
      ))}
    </>
  );
}
