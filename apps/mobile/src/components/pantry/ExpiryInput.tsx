import type { ExpirationDateType } from '@freshhome/shared';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppText, Segmented, TextField } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { parseDateInput } from '@/lib/inventory';
import { useTheme } from '@/theme/theme';

/**
 * Expiry date exactly as printed (DD/MM/YYYY) plus what kind of date it is.
 * Nothing is guessed: an empty field means "no date yet".
 */
export function ExpiryInput({
  value,
  onChange,
  type,
  onTypeChange,
  error,
  autoFocus,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  type: ExpirationDateType;
  onTypeChange: (t: ExpirationDateType) => void;
  error?: string | undefined;
  autoFocus?: boolean;
  onSubmit?: () => void;
}) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const parsed = parseDateInput(value);
  const preview =
    parsed && parsed !== 'invalid'
      ? new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${parsed}T00:00:00Z`))
      : undefined;

  return (
    <View style={{ gap: space.sm }}>
      <TextField
        label={t('pantry.expiresOn')}
        placeholder={t('pantry.datePlaceholder')}
        value={value}
        onChangeText={onChange}
        error={error}
        hint={preview ?? t('pantry.dateHint')}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        autoFocus={autoFocus}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
      />
      {parsed && parsed !== 'invalid' ? (
        <View style={{ gap: space.xs }}>
          <AppText variant="footnote" tone="secondary">
            {t('pantry.dateTypeLabel')}
          </AppText>
          <Segmented
            accessibilityLabel={t('pantry.dateTypeLabel')}
            value={type}
            onChange={onTypeChange}
            options={(['USE_BY', 'BEST_BEFORE', 'UNSPECIFIED'] as const).map((v) => ({ value: v, label: t(`pantry.dateType.${v}`) }))}
          />
          {type !== 'UNSPECIFIED' ? (
            <AppText variant="footnote" tone="secondary">
              {type === 'USE_BY' ? t('pantry.useByNote') : t('pantry.bestBeforeNote')}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
