import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { forgotPasswordSchema } from '@freshhome/shared';
import { Button, EmptyState, InlineAlert, Screen, TextField } from '@/components/ui';
import { authApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';

export default function ForgotPassword() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const caps = useQuery({ queryKey: ['auth-capabilities'], queryFn: authApi.capabilities, retry: false });
  const send = useMutation({ mutationFn: authApi.forgotPassword });

  if (send.isSuccess) {
    return (
      <Screen>
        <EmptyState
          icon="mail"
          title={t('auth.forgot.sentTitle')}
          body={t('auth.forgot.sentBody')}
          action={<Button title={t('common.done')} onPress={() => router.back()} />}
        />
      </Screen>
    );
  }

  const submit = () => {
    const v = validate(t, forgotPasswordSchema, { email });
    if (!v.ok) return setError(v.errors['email']);
    setError(undefined);
    send.mutate(v.data.email);
  };

  return (
    <Screen title={t('auth.forgot.title')} subtitle={t('auth.forgot.body')} keyboard>
      {caps.data && !caps.data.passwordResetEmail ? <InlineAlert tone="warning" message={t('auth.forgot.mailNotConfigured')} /> : null}
      <TextField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="send"
        onSubmitEditing={submit}
        error={error}
        autoFocus
      />
      {send.error ? <InlineAlert message={errorMessage(t, send.error)} /> : null}
      <Button title={t('auth.forgot.submit')} onPress={submit} loading={send.isPending} />
    </Screen>
  );
}
