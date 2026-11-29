import type { NutritionPer100, ProductInfoDto } from '@freshhome/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, View } from 'react-native';
import { NutriScore } from '@/components/nutrition/NutriScore';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { intlLocale } from '@/i18n';
import { ApiError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';
import { listKeys, listsApi, newId, useLists } from '@/lib/lists';
import { nutritionApi, nutritionKeys, useProduct } from '@/lib/nutrition';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

const ROWS: Array<{ key: keyof NutritionPer100; label: 'energy' | 'fat' | 'saturatedFat' | 'carbohydrates' | 'sugars' | 'fiber' | 'proteins' | 'salt'; unit: string; indent?: boolean }> = [
  { key: 'energyKcal', label: 'energy', unit: 'kcal' },
  { key: 'fat', label: 'fat', unit: 'g' },
  { key: 'saturatedFat', label: 'saturatedFat', unit: 'g', indent: true },
  { key: 'carbohydrates', label: 'carbohydrates', unit: 'g' },
  { key: 'sugars', label: 'sugars', unit: 'g', indent: true },
  { key: 'fiber', label: 'fiber', unit: 'g' },
  { key: 'proteins', label: 'proteins', unit: 'g' },
  { key: 'salt', label: 'salt', unit: 'g' },
];

export default function ProductScreen() {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const qc = useQueryClient();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { household } = useActiveHousehold();
  const q = useProduct(household?.id, code);
  const lists = useLists(household?.id);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const readOnly = household?.role === 'READ_ONLY';
  const fmt = (n: number) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(n);
  const listAllergens = (a: string[]) => a.map((x) => t(`nutrition.allergen.${x}`, { defaultValue: x })).join(', ');

  const link = useMutation({
    mutationFn: (n: string) => nutritionApi.link(household!.id, { code: code!, name: n }),
    onSuccess: (p) => {
      qc.setQueryData(nutritionKeys.product(household!.id, code!), p);
      void qc.invalidateQueries({ queryKey: nutritionKeys.overview(household!.id) });
      setNaming(false);
    },
    onError: (e) => toast({ message: errorMessage(t, e) }),
  });

  const unavailable = q.error instanceof ApiError && q.error.code === 'LOOKUP_UNAVAILABLE';
  if (!q.data && !unavailable) {
    return <Screen title={t('nutrition.title')}>{q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={320} />}</Screen>;
  }
  const p: ProductInfoDto | null = q.data ?? null;
  const displayName = p?.household?.name ?? p?.name ?? null;

  /** Make sure the household's own product exists for this barcode, then act on it. */
  const ensureLinked = async (): Promise<ProductInfoDto> => {
    if (p?.household) return p;
    return link.mutateAsync(name.trim() || displayName || code!);
  };
  const toList = async () => {
    const linked = await ensureLinked();
    const list = lists.data?.find((l) => l.isDefault) ?? lists.data?.[0];
    if (!list || !linked.household) return;
    await listsApi.addItem(list.id, { id: newId(), name: linked.household.name, categoryCode: linked.categoryCode });
    void qc.invalidateQueries({ queryKey: listKeys.one(list.id) });
    void qc.invalidateQueries({ queryKey: listKeys.all(household!.id) });
    toast({ message: t('nutrition.product.addedToList', { name: linked.household.name }) });
  };
  const toPantry = async () => {
    const linked = await ensureLinked();
    if (!linked.household) return;
    router.push(`/pantry/add?name=${encodeURIComponent(linked.household.name)}&category=${linked.categoryCode}` as never);
  };

  const nameForm = (
    <View style={{ gap: space.md }}>
      <TextField label={t('nutrition.product.nameLabel')} value={name} onChangeText={setName} placeholder={displayName ?? ''} maxLength={120} autoFocus />
      <Button title={t('pantry.save')} size="md" fullWidth={false} loading={link.isPending} onPress={() => name.trim() && link.mutate(name.trim())} />
    </View>
  );

  const actions = !readOnly ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Button title={t('nutrition.product.toList')} icon="cart" size="md" fullWidth={false} disabled={!displayName && !name.trim()} onPress={() => void toList().catch((e) => toast({ message: errorMessage(t, e) }))} />
      <Button title={t('nutrition.product.toPantry')} icon="inventory" size="md" variant="secondary" fullWidth={false} disabled={!displayName && !name.trim()} onPress={() => void toPantry().catch((e) => toast({ message: errorMessage(t, e) }))} />
    </View>
  ) : null;

  // ---- not in any database (or the database is down): let the household name it
  if (!p || !p.found) {
    return (
      <Screen title={t('nutrition.title')} subtitle={code} keyboard>
        <Card>
          <EmptyState icon="barcode" title={t('nutrition.product.notFoundTitle')} body={unavailable ? t('nutrition.product.unavailable') : t('nutrition.product.notFoundBody')} />
        </Card>
        {!readOnly ? (
          <Card>
            <View style={{ gap: space.lg }}>
              {nameForm}
              {actions}
            </View>
          </Card>
        ) : null}
      </Screen>
    );
  }

  const n = p.nutrition;
  return (
    <Screen title={displayName ?? code!} subtitle={[p.brand, p.quantityText].filter(Boolean).join(' · ') || code} keyboard>
      {p.watch && (p.watch.contains.length || p.watch.mayContain.length) ? (
        <Card tone={p.watch.contains.length ? 'danger' : 'warning'}>
          <View style={{ flexDirection: 'row', gap: space.md }} accessibilityRole="alert">
            <Icon name="alert" size={22} color={p.watch.contains.length ? colors.danger : colors.warning} />
            <View style={{ flex: 1, gap: 4 }}>
              {p.watch.contains.length ? <AppText variant="subheadStrong">{t('nutrition.product.watchHit', { list: listAllergens(p.watch.contains) })}</AppText> : null}
              {p.watch.mayContain.length ? <AppText variant="subhead">{t('nutrition.product.watchMay', { list: listAllergens(p.watch.mayContain) })}</AppText> : null}
              <AppText variant="footnote" tone="secondary">
                {t('nutrition.watch.disclaimer')}
              </AppText>
            </View>
          </View>
        </Card>
      ) : null}

      <Card>
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
          {p.imageUrl ? <Image source={{ uri: p.imageUrl }} accessibilityIgnoresInvertColors style={{ width: 88, height: 88, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} resizeMode="contain" /> : null}
          <View style={{ flex: 1, gap: space.sm }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
              <NutriScore grade={p.nutriScore} />
              {p.novaGroup ? (
                <View accessible accessibilityLabel={`${t('nutrition.product.nova', { group: p.novaGroup })}. ${t('nutrition.product.novaHint')}`} style={{ borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.surfaceMuted }}>
                  <AppText variant="subheadStrong">{t('nutrition.product.nova', { group: p.novaGroup })}</AppText>
                </View>
              ) : null}
            </View>
            {p.novaGroup ? (
              <AppText variant="caption" tone="tertiary">
                {t('nutrition.product.novaHint')}
              </AppText>
            ) : null}
            {p.household ? (
              <AppText variant="footnote" tone="secondary">
                {t('nutrition.product.inPantry', { qty: fmt(p.household.inPantry) })}
              </AppText>
            ) : null}
          </View>
        </View>
        <View style={{ marginTop: space.lg, gap: space.md }}>
          {actions}
          {!readOnly ? (naming ? nameForm : <Button title={t('nutrition.product.rename')} variant="ghost" size="md" fullWidth={false} onPress={() => setNaming(true)} />) : null}
        </View>
      </Card>

      <Card>
        <View style={{ gap: space.sm }}>
          <AppText variant="headline" accessibilityRole="header">
            {t('nutrition.product.allergens')}
          </AppText>
          {!p.allergenDataAvailable ? (
            <AppText variant="subhead">{t('nutrition.product.noAllergenData')}</AppText>
          ) : (
            <>
              {p.allergens.length ? <AppText variant="subhead">{t('nutrition.product.contains', { list: listAllergens(p.allergens) })}</AppText> : null}
              {p.traces.length ? <AppText variant="subhead">{t('nutrition.product.mayContain', { list: listAllergens(p.traces) })}</AppText> : null}
              {!p.allergens.length && !p.traces.length ? <AppText variant="subhead">{t('nutrition.product.noneListed')}</AppText> : null}
            </>
          )}
          <AppText variant="footnote" tone="secondary">
            {t('nutrition.product.labelWarning')}
          </AppText>
        </View>
      </Card>

      <Card>
        <View style={{ gap: space.sm }}>
          <AppText variant="headline" accessibilityRole="header">
            {t('nutrition.product.nutrition')}
          </AppText>
          {n ? (
            ROWS.map((r, i) => {
              const v = n[r.key];
              const extra = r.key === 'energyKcal' && n.energyKj != null ? ` (${fmt(n.energyKj)} kJ)` : '';
              return (
                <View key={r.key} style={{ flexDirection: 'row', paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline }}>
                  <AppText variant={r.indent ? 'footnote' : 'subhead'} tone={r.indent ? 'secondary' : 'primary'} style={{ flex: 1, paddingLeft: r.indent ? space.md : 0 }}>
                    {t(`nutrition.product.${r.label}`)}
                  </AppText>
                  <AppText variant="subhead" style={{ fontVariant: ['tabular-nums'] }}>
                    {v == null ? t('nutrition.product.notProvided') : `${fmt(v)} ${r.unit}${extra}`}
                  </AppText>
                </View>
              );
            })
          ) : (
            <AppText variant="subhead" tone="secondary">
              {t('nutrition.product.noNutrition')}
            </AppText>
          )}
        </View>
      </Card>

      {p.ingredientsText ? (
        <Card>
          <View style={{ gap: space.sm }}>
            <AppText variant="headline" accessibilityRole="header">
              {t('nutrition.product.ingredients')}
            </AppText>
            <AppText variant="subhead">{p.ingredientsText}</AppText>
          </View>
        </Card>
      ) : null}

      <AppText variant="caption" tone="tertiary" style={{ textAlign: 'center' }}>
        {p.source === 'OPEN_FOOD_FACTS'
          ? `${t('nutrition.product.source')}${p.lastModified ? ` · ${t('nutrition.product.updated', { date: new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium' }).format(new Date(p.lastModified)) })}` : ''}`
          : t('nutrition.product.householdSource')}
      </AppText>
    </Screen>
  );
}
