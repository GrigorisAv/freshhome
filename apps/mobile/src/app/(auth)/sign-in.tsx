import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type TextInputInstance } from 'react-native';
import { type AuthResponse, isMfaChallenge, loginSchema } from '@freshhome/shared';
import { AppText, Button, Icon, InlineAlert, Screen, TextField } from '@/components/ui';
import { authApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';
import { haptic } from '@/lib/haptics';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

export default function SignIn() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const acceptAuth = useSession((s) => s.acceptAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const passwordRef = useRef<TextInputInstance>(null);

  const done = async (auth: AuthResponse) => {
    haptic.success();
    await acceptAuth(auth);
  };

  const login = useMutation({
    mutationFn: authApi.login,
    onSuccess: async (r) => {
      if (isMfaChallenge(r)) return setMfaToken(r.mfaToken);
      await done(r);
    },
    onError: () => haptic.error(),
  });
  const verify = useMutation({ mutationFn: authApi.verifyMfa, onSuccess: done, onError: () => haptic.error() });

  const submit = () => {
    const v = validate(t, loginSchema, { email, password, rememberMe });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    login.mutate(v.data);
  };

  if (mfaToken) {
    return (
      <Screen title={t('mfa.title')} subtitle={t('mfa.body')} keyboard>
        <TextField
          label={t('mfa.code')}
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          autoFocus
          onSubmitEditing={() => verify.mutate({ mfaToken, code })}
          style={{ letterSpacing: 6, fontVariant: ['tabular-nums'] }}
        />
        {verify.error ? <InlineAlert message={errorMessage(t, verify.error)} /> : null}
        <Button title={t('mfa.submit')} onPress={() => verify.mutate({ mfaToken, code })} loading={verify.isPending} disabled={code.length !== 6} />
        <Button title={t('common.back')} variant="ghost" onPress={() => setMfaToken(null)} />
      </Screen>
    );
  }

  return (
    <Screen title={t('auth.signIn.title')} keyboard>
      <TextField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        error={errors['email']}
        autoFocus
      />
      <TextField
        ref={passwordRef}
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secure
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={errors['password']}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: rememberMe }}
        onPress={() => setRememberMe((v) => !v)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 }}
      >
        <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: rememberMe ? colors.accent : colors.textTertiary, backgroundColor: rememberMe ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {rememberMe ? <Icon name="checkSmall" size={14} color={colors.onAccent} weight="bold" /> : null}
        </View>
        <AppText variant="subhead">{t('auth.signIn.rememberMe')}</AppText>
      </Pressable>
      {login.error ? <InlineAlert message={errorMessage(t, login.error)} /> : null}
      <Button title={t('auth.signIn.submit')} onPress={submit} loading={login.isPending} />
      <Button title={t('auth.signIn.forgot')} variant="ghost" onPress={() => router.push('/forgot-password')} />
      <AppText variant="subhead" tone="accent" center onPress={() => router.replace('/sign-up')} accessibilityRole="link" suppressHighlighting>
        {t('auth.signIn.noAccount')}
      </AppText>
    </Screen>
  );
}
