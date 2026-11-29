import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { createHouseholdSchema, DEFAULT_TIMEZONE } from '@freshhome/shared';
import { JoinHouseholdForm } from '@/components/JoinHouseholdForm';
import { AppText, Button, Card, InlineAlert, Screen, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';
import { haptic } from '@/lib/haptics';
import { useCreateHousehold } from '@/lib/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

export default function Onboarding() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const user = useSession((s) => s.user);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const create = useCreateHousehold();

  const submit = () => {
    // Device timezone if it is valid; Europe/Athens otherwise (configurable later in settings).
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
    const v = validate(t, createHouseholdSchema, { name, timezone: deviceTz });
    if (!v.ok) return setError(v.errors['name']);
    setError(undefined);
    create.mutate(v.data, { onSuccess: () => haptic.success(), onError: () => haptic.error() });
  };

  return (
    <Screen title={t('onboarding.title')} subtitle={t('onboarding.subtitle')} keyboard>
      {!code ? (
        <Card>
          <View style={{ gap: space.md }}>
            <AppText variant="headline">{t('onboarding.create.title')}</AppText>
            <AppText variant="subhead" tone="secondary">
              {t('onboarding.create.body')}
            </AppText>
            <TextField
              label={t('onboarding.create.nameLabel')}
              placeholder={t('onboarding.create.namePlaceholder')}
              value={name}
              onChangeText={setName}
              returnKeyType="done"
              onSubmitEditing={submit}
              error={error}
            />
            {create.error ? <InlineAlert message={errorMessage(t, create.error)} /> : null}
            <Button title={t('onboarding.create.submit')} onPress={submit} loading={create.isPending} />
          </View>
        </Card>
      ) : null}
      <Card>
        <View style={{ gap: space.md }}>
          <AppText variant="headline">{t('onboarding.join.title')}</AppText>
          <AppText variant="subhead" tone="secondary">
            {t('onboarding.join.body')}
          </AppText>
          <JoinHouseholdForm initialCode={code} />
        </View>
      </Card>
      {user ? (
        <AppText variant="footnote" tone="tertiary" center>
          {user.email}
        </AppText>
      ) : null}
    </Screen>
  );
}
