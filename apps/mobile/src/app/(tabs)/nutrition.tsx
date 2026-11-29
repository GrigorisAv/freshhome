import { EU_ALLERGENS, type EuAllergen } from '@freshhome/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Switch, View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { BarcodeEntry } from '@/components/nutrition/BarcodeEntry';
import { NutriScore } from '@/components/nutrition/NutriScore';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { nutritionApi, nutritionKeys, useNutritionOverview } from '@/lib/nutrition';
import { useActiveHousehold } from '@/lib/queries';
import { overlineCase } from '@/lib/text';
import { useTheme } from '@/theme/theme';

/** Allergen watch: health data, so it is stored only with explicit consent and can be deleted in one tap. */
function AllergenWatch({ initial, consentAt, onSaved }: { initial: string[]; consentAt: string | null; onSaved: () => void }) {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const [selected, setSelected] = useState<string[]>(initial);
  const [consent, setConsent] = useState(!!consentAt);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSelected(initial);
    setConsent(!!consentAt);
  }, [initial, consentAt]);

  const save = async (allergens: string[], c: boolean) => {
    setBusy(true);
    try {
      await nutritionApi.setWatch({ consent: c, allergens: allergens as never });
      toast({ message: c ? t('nutrition.watch.saved') : t('nutrition.watch.removed') });
      onSaved();
    } catch (e) {
      toast({ message: errorMessage(t, e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <View style={{ gap: space.md }}>
        <AppText variant="headline" accessibilityRole="header">
          {t('nutrition.watch.title')}
        </AppText>
        <AppText variant="subhead" tone="secondary">
          {t('nutrition.watch.body')}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {EU_ALLERGENS.map((a) => (
            <Chip key={a} label={t(`nutrition.allergen.${a as EuAllergen}`)} selected={selected.includes(a)} onPress={() => setSelected((s) => (s.includes(a) ? s.filter((x) => x !== a) : [...s, a]))} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Switch accessibilityLabel={t('nutrition.watch.consent')} value={consent} onValueChange={setConsent} trackColor={{ true: colors.accent, false: colors.surfaceMuted }} thumbColor={colors.surface} />
          <AppText variant="footnote" style={{ flex: 1 }}>
            {t('nutrition.watch.consent')}
          </AppText>
        </View>
        {selected.length && !consent ? <InlineAlert tone="info" message={t('nutrition.watch.consentNeeded')} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button title={t('nutrition.watch.save')} size="md" fullWidth={false} loading={busy} disabled={!consent || !selected.length} onPress={() => void save(selected, true)} />
          {consentAt ? <Button title={t('nutrition.watch.remove')} size="md" variant="ghost" fullWidth={false} onPress={() => void save([], false)} /> : null}
        </View>
        <AppText variant="caption" tone="tertiary">
          {t('nutrition.watch.disclaimer')}
        </AppText>
      </View>
    </Card>
  );
}

export default function NutritionTab() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const { household } = useActiveHousehold();
  const o = useNutritionOverview(household?.id);

  return (
    <Screen title={t('nutrition.title')} tabBarInset wide keyboard refreshing={o.isRefetching} onRefresh={() => void o.refetch()}>
      <Card>
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
            <Icon name="barcode" size={24} color={colors.brand} />
            <AppText variant="headline" style={{ flex: 1 }}>
              {t('nutrition.scanTitle')}
            </AppText>
          </View>
          <AppText variant="subhead" tone="secondary">
            {t('nutrition.scanBody')}
          </AppText>
          <BarcodeEntry />
        </View>
      </Card>

      <View style={{ gap: space.xs }}>
        <AppText variant="overline" tone="secondary" style={{ marginLeft: space.sm }} accessibilityRole="header">
          {overlineCase(t('nutrition.overview.title'))}
        </AppText>
        {o.error ? <InlineAlert message={errorMessage(t, o.error)} /> : null}
        {!o.data ? (
          <Skeleton height={120} />
        ) : o.data.products.length ? (
          <Card padded={false}>
            {o.data.products.map((p, i) => (
              <Pressable
                key={p.productId}
                accessibilityRole="button"
                accessibilityLabel={`${p.name}${p.nutriScore ? `, Nutri-Score ${p.nutriScore.toUpperCase()}` : ''}${p.watchHits.length ? `, ${p.watchHits.map((a) => t(`nutrition.allergen.${a as EuAllergen}`)).join(', ')}` : ''}`}
                onPress={() => router.push(`/product/${p.code}` as never)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 56, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="body" numberOfLines={1}>
                    {p.name}
                  </AppText>
                  {p.watchHits.length ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Icon name="alert" size={14} color={colors.danger} />
                      <AppText variant="footnote" tone="danger" numberOfLines={1}>
                        {p.watchHits.map((a) => t(`nutrition.allergen.${a as EuAllergen}`)).join(', ')}
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <NutriScore grade={p.nutriScore} size="sm" />
                <Icon name="chevronRight" size={14} color={colors.textTertiary} />
              </Pressable>
            ))}
          </Card>
        ) : (
          <Card>
            <EmptyState icon="nutrition" title={t('nutrition.overview.title')} body={t('nutrition.overview.empty')} />
          </Card>
        )}
        {o.data?.withoutData ? (
          <AppText variant="footnote" tone="secondary" style={{ marginLeft: space.sm }}>
            {t('nutrition.overview.withoutData', { count: o.data.withoutData })}
          </AppText>
        ) : null}
      </View>

      {o.data ? <AllergenWatch initial={o.data.watch.allergens} consentAt={o.data.watch.consentAt} onSaved={() => void qc.invalidateQueries({ queryKey: nutritionKeys.overview(household?.id ?? '') })} /> : null}

      <AppText variant="caption" tone="tertiary" style={{ textAlign: 'center' }}>
        {t('nutrition.product.source')}
      </AppText>
    </Screen>
  );
}
