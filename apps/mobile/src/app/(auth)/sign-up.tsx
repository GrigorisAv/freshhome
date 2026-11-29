import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, type TextInputInstance, View } from 'react-native';
import { registerSchema } from '@freshhome/shared';
import { AppText, Button, Icon, InlineAlert, Screen, TextField } from '@/components/ui';
import i18n from '@/i18n';
import { authApi } from '@/lib/api';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { validate } from '@/lib/forms';
import { haptic } from '@/lib/haptics';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

export default function SignUp() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const acceptAuth = useSession((s) => s.acceptAuth);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const register = useMutation({
    mutationFn: authApi.register,
    onSuccess: async (auth) => {
      haptic.success();
      await acceptAuth(auth);
    },
    onError: (e) => {
      haptic.error();
      setErrors(fieldErrors(t, e));
    },
  });

  const submit = () => {
    const locale = i18n.language === 'en' ? 'en' : 'el';
    const v = validate(t, registerSchema, { displayName, email, password, locale, acceptTerms });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    register.mutate(v.data);
  };

  return (
    <Screen title={t('auth.signUp.title')} subtitle={t('auth.signUp.subtitle')} keyboard>
      <TextField
        label={t('auth.name')}
        placeholder={t('auth.namePlaceholder')}
        value={displayName}
        onChangeText={setDisplayName}
        autoComplete="name"
        textContentType="givenName"
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
        error={errors['displayName']}
        autoFocus
      />
      <TextField
        ref={emailRef}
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
      />
      <TextField
        ref={passwordRef}
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
        hint={t('auth.signUp.passwordHint')}
        error={errors['password']}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: acceptTerms }}
        accessibilityLabel={`${t('auth.signUp.acceptPrefix')} ${t('auth.signUp.terms')} ${t('auth.signUp.and')} ${t('auth.signUp.privacy')}`}
        onPress={() => setAcceptTerms((v) => !v)}
        style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', minHeight: 44 }}
      >
        <View style={{ width: 24, height: 24, marginTop: 2, borderRadius: 6, borderWidth: 1.5, borderColor: acceptTerms ? colors.accent : errors['acceptTerms'] ? colors.danger : colors.textTertiary, backgroundColor: acceptTerms ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {acceptTerms ? <Icon name="checkSmall" size={15} color={colors.onAccent} weight="bold" /> : null}
        </View>
        <AppText variant="subhead" style={{ flex: 1 }}>
          {t('auth.signUp.acceptPrefix')}{' '}
          <AppText variant="subheadStrong" tone="accent" accessibilityRole="link" onPress={() => router.push('/legal/terms' as never)}>
            {t('auth.signUp.terms')}
          </AppText>{' '}
          {t('auth.signUp.and')}{' '}
          <AppText variant="subheadStrong" tone="accent" accessibilityRole="link" onPress={() => router.push('/legal/privacy' as never)}>
            {t('auth.signUp.privacy')}
          </AppText>
          .
        </AppText>
      </Pressable>
      {errors['acceptTerms'] ? <InlineAlert message={errors['acceptTerms']} /> : null}
      {register.error && !Object.keys(errors).length ? <InlineAlert message={errorMessage(t, register.error)} /> : null}
      <Button title={t('auth.signUp.submit')} onPress={submit} loading={register.isPending} />
      <AppText variant="subhead" tone="accent" center onPress={() => router.replace('/sign-in')} accessibilityRole="link" suppressHighlighting>
        {t('auth.signUp.haveAccount')}
      </AppText>
    </Screen>
  );
}
