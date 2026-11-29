import { normalizeBarcode } from '@freshhome/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/theme';

/** Scan button plus typed entry (works everywhere, including browsers without camera barcode support). */
export function BarcodeEntry({ autoFocus, showScan = true }: { autoFocus?: boolean; showScan?: boolean }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string>();
  const search = () => {
    const c = normalizeBarcode(code);
    if (!c) return setErr(t('nutrition.invalidCode'));
    setErr(undefined);
    setCode('');
    router.push(`/product/${c}` as never);
  };
  return (
    <View style={{ gap: space.md }}>
      {showScan ? <Button title={t('nutrition.scan')} icon="barcode" onPress={() => router.push('/scan' as never)} /> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('nutrition.manualLabel')} placeholder={t('nutrition.manualPlaceholder')} value={code} onChangeText={(v) => setCode(v.replace(/[^\d]/g, ''))} keyboardType="number-pad" maxLength={14} error={err} onSubmitEditing={search} returnKeyType="search" autoFocus={autoFocus} />
        </View>
        <View style={{ marginBottom: err ? 26 : 0 }}>
          <Button title={t('nutrition.manualSearch')} size="md" variant="secondary" fullWidth={false} onPress={search} />
        </View>
      </View>
    </View>
  );
}
