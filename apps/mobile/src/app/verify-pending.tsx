import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, InlineAlert, Screen } from '@/components/ui';
import { authApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/queries';
import { useSession } from '@/state/session';

/** Shown after registration until the e-mail address is confirmed (step 2 of the trial flow). */
export default function VerifyPending() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const signOut = useSession((s) => s.signOut);
  const resend = useMutation({ mutationFn: authApi.resendVerification });
  return (
    <Screen>
      <EmptyState icon="mail" title={t('verify.title')} body={t('verify.body', { email: user?.email ?? '' })} />
      {resend.isSuccess ? <InlineAlert tone="info" message={t('verify.resent')} /> : null}
      {resend.error ? <InlineAlert message={errorMessage(t, resend.error)} /> : null}
      <Button title={t('verify.checked')} onPress={() => void qc.invalidateQueries({ queryKey: queryKeys.me })} />
      <Button title={t('verify.resend')} variant="secondary" onPress={() => resend.mutate()} loading={resend.isPending} />
      <Button title={t('billing.signOut')} variant="ghost" onPress={() => void signOut().then(() => qc.clear())} />
    </Screen>
  );
}
