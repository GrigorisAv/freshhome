import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { joinHouseholdSchema } from '@freshhome/shared';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';
import { haptic } from '@/lib/haptics';
import { useJoinHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';
import { Button, InlineAlert, TextField } from './ui';

/** Formats as the user types: abcdef23 → ABCD-EF23. */
function formatCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function JoinHouseholdForm({ initialCode, onJoined }: { initialCode?: string; onJoined?: () => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [code, setCode] = useState(formatCode(initialCode ?? ''));
  const [error, setError] = useState<string>();
  const join = useJoinHousehold();

  const submit = () => {
    const v = validate(t, joinHouseholdSchema, { code });
    if (!v.ok) return setError(v.errors['code']);
    setError(undefined);
    join.mutate(v.data.code, {
      onSuccess: () => {
        haptic.success();
        onJoined?.();
      },
      onError: () => haptic.error(),
    });
  };

  return (
    <View style={{ gap: space.md }}>
      <TextField
        label={t('onboarding.join.codeLabel')}
        placeholder={t('onboarding.join.codePlaceholder')}
        value={code}
        onChangeText={(v) => setCode(formatCode(v))}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={9}
        returnKeyType="go"
        onSubmitEditing={submit}
        error={error}
        style={{ letterSpacing: 2, fontVariant: ['tabular-nums'] }}
      />
      {join.error ? <InlineAlert message={errorMessage(t, join.error)} /> : null}
      <Button title={t('onboarding.join.submit')} variant="secondary" onPress={submit} loading={join.isPending} />
    </View>
  );
}
