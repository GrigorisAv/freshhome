import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { passwordSchema } from '@freshhome/shared';
import { Button, EmptyState, InlineAlert, Screen, TextField } from '@/components/ui';
import { authApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';

/** Opened from the e-mailed deep link: freshhome://reset-password?token=… */
export default function ResetPassword() {
  const { t } = useTranslation();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const reset = useMutation({ mutationFn: (p: string) => authApi.resetPassword(token ?? '', p) });

  if (!token) {
    return (
      <Screen>
        <EmptyState icon="alert" title={t('auth.reset.title')} body={t('auth.reset.missingToken')} action={<Button title={t('common.close')} onPress={() => router.replace('/')} />} />
      </Screen>
    );
  }
  if (reset.isSuccess) {
    return (
      <Screen>
        <EmptyState icon="check" title={t('auth.reset.successTitle')} body={t('auth.reset.successBody')} action={<Button title={t('common.continue')} onPress={() => router.replace('/sign-in')} />} />
      </Screen>
    );
  }

  const submit = () => {
    const v = validate(t, passwordSchema, password);
    if (!v.ok) return setError(Object.values(v.errors)[0]);
    setError(undefined);
    reset.mutate(v.data);
  };

  return (
    <Screen title={t('auth.reset.title')} keyboard>
      <TextField
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('auth.signUp.passwordHint')}
        error={error}
        onSubmitEditing={submit}
        autoFocus
      />
      {reset.error ? <InlineAlert message={errorMessage(t, reset.error)} /> : null}
      <Button title={t('auth.reset.submit')} onPress={submit} loading={reset.isPending} />
    </Screen>
  );
}
