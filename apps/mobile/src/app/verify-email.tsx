import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, Screen, Skeleton } from '@/components/ui';
import { authApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/queries';

/** Target of the e-mailed link: /verify-email?token=… */
export default function VerifyEmail() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const verify = useMutation({
    mutationFn: authApi.verifyEmail,
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.me }),
  });

  useEffect(() => {
    if (token && verify.isIdle) verify.mutate(token);
  }, [token, verify]);

  if (!token) {
    return (
      <Screen>
        <EmptyState icon="alert" title={t('verify.title')} body={t('verify.missingToken')} action={<Button title={t('common.close')} onPress={() => router.replace('/')} />} />
      </Screen>
    );
  }
  return (
    <Screen>
      {verify.isPending || verify.isIdle ? <Skeleton height={160} /> : null}
      {verify.isSuccess ? (
        <EmptyState icon="check" title={t('verify.successTitle')} body={t('verify.successBody')} action={<Button title={t('common.continue')} onPress={() => router.replace('/')} />} />
      ) : null}
      {verify.isError ? (
        <EmptyState icon="alert" title={t('verify.title')} body={errorMessage(t, verify.error)} action={<Button title={t('common.close')} onPress={() => router.replace('/')} />} />
      ) : null}
    </Screen>
  );
}
