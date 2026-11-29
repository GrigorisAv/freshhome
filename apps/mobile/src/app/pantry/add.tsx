import { addBatchSchema, categorizeProductName, type ExpirationDateType, LOCATION_FOR_CATEGORY, type Unit } from '@freshhome/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type TextInputInstance, View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { ExpiryInput } from '@/components/pantry/ExpiryInput';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { validate } from '@/lib/forms';
import { locationLabel, parseDateInput, useInventory, usePantryActions } from '@/lib/inventory';
import { newId, parsePriceInput } from '@/lib/lists';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

const UNITS: Unit[] = ['PIECE', 'PACK', 'KG', 'G', 'L', 'ML', 'BOTTLE', 'CARTON', 'CAN', 'JAR'];

/** Add something that is already at home. Only the name is required; the date is optional and never guessed. */
export default function AddToPantry() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const { household } = useActiveHousehold();
  const inv = useInventory(household?.id);
  const actions = usePantryActions(household?.id ?? '');
  const nameRef = useRef<TextInputInstance>(null);

  // Pre-filled when coming from a scanned product.
  const params = useLocalSearchParams<{ name?: string; category?: string }>();
  const [name, setName] = useState(typeof params.name === 'string' ? params.name.slice(0, 120) : '');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<Unit>('PIECE');
  const [locationId, setLocationId] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [type, setType] = useState<ExpirationDateType>('UNSPECIFIED');
  const [noExpiration, setNoExpiration] = useState(false);
  const [price, setPrice] = useState('');
  const [minimum, setMinimum] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  if (!inv.data) return <Screen title={t('pantry.addTitle')}>{inv.error ? <InlineAlert message={errorMessage(t, inv.error)} /> : <Skeleton height={300} />}</Screen>;
  const locations = inv.data.locations;
  // Suggested location from the product's category, until the user picks one.
  const suggestedKind = name.trim() ? LOCATION_FOR_CATEGORY[categorizeProductName(name)] : null;
  const effectiveLocation = locationId ?? locations.find((l) => l.kind === suggestedKind)?.id ?? null;

  const reset = () => {
    setName('');
    setQty('1');
    setDate('');
    setType('UNSPECIFIED');
    setNoExpiration(false);
    setPrice('');
    setMinimum('');
    setLocationId(null);
    setErrors({});
    nameRef.current?.focus();
  };

  const save = async (another: boolean) => {
    const e: Record<string, string | undefined> = {};
    const iso = noExpiration ? null : parseDateInput(date);
    if (iso === 'invalid') e.date = t('pantry.dateInvalid');
    const cents = parsePriceInput(price);
    if (cents === undefined) e.price = t('admin.plans.invalidAmount');
    const quantity = Number(qty.replace(',', '.'));
    const min = minimum.trim() ? Number(minimum.replace(',', '.')) : null;
    if (min != null && (!Number.isFinite(min) || min < 0)) e.minimum = t('validation.required');
    const v = validate(t, addBatchSchema, {
      id: newId(),
      name,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : -1,
      unit,
      ...(effectiveLocation ? { storageLocationId: effectiveLocation } : {}),
      ...(iso && iso !== 'invalid' ? { expiresOn: iso, expirationType: type } : {}),
      noExpiration,
      ...(typeof params.category === 'string' && params.category ? { categoryCode: params.category } : {}),
      ...(cents != null && cents !== undefined ? { priceCents: cents } : {}),
      ...(min != null ? { minimumQuantity: min } : {}),
    });
    if (!v.ok) Object.assign(e, { name: v.errors['name'], qty: v.errors['quantity'] ? t('validation.required') : undefined });
    if (Object.values(e).some(Boolean) || !v.ok) return setErrors(e);
    try {
      const r = await actions.add.mutateAsync(v.data);
      toast({ message: t('pantry.added', { name: r.batch.name }) });
      if (another) reset();
      else if (router.canGoBack()) router.back();
      else router.replace('/pantry' as never);
    } catch {
      /* toast from the hook */
    }
  };

  return (
    <Screen title={t('pantry.addTitle')} keyboard>
      <Card>
        <View style={{ gap: space.lg }}>
          <TextField ref={nameRef} label={t('pantry.name')} placeholder={t('pantry.namePlaceholder')} value={name} onChangeText={setName} error={errors.name} autoFocus maxLength={120} />

          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
            <View style={{ width: 110 }}>
              <TextField label={t('pantry.quantity')} value={qty} onChangeText={setQty} keyboardType="decimal-pad" error={errors.qty} maxLength={8} />
            </View>
            <View style={{ flex: 1, gap: space.xs }}>
              <AppText variant="footnote" tone="secondary">
                {t('pantry.unit')}
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {UNITS.map((u) => (
                  <Chip key={u} label={t(`lists.units.${u}`)} selected={unit === u} onPress={() => setUnit(u)} />
                ))}
              </View>
            </View>
          </View>

          <View style={{ gap: space.xs }}>
            <AppText variant="footnote" tone="secondary">
              {t('pantry.location')}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {locations.map((l) => (
                <Chip key={l.id} label={locationLabel(t, l)} selected={effectiveLocation === l.id} onPress={() => setLocationId(l.id)} />
              ))}
            </View>
          </View>

          {!noExpiration ? <ExpiryInput value={date} onChange={(v) => { setDate(v); setErrors((x) => ({ ...x, date: undefined })); }} type={type} onTypeChange={setType} error={errors.date} /> : null}
          <View style={{ flexDirection: 'row' }}>
            <Chip label={t('pantry.noExpiration')} selected={noExpiration} onPress={() => setNoExpiration((v) => !v)} />
          </View>

          <TextField label={t('pantry.price')} value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0,00" error={errors.price} maxLength={9} />
          <TextField label={t('pantry.minimum')} hint={t('pantry.minimumHint')} value={minimum} onChangeText={setMinimum} keyboardType="decimal-pad" error={errors.minimum} maxLength={8} />

          <View style={{ gap: space.sm }}>
            <Button title={t('pantry.save')} onPress={() => void save(false)} loading={actions.add.isPending} />
            <Button title={t('pantry.saveAndAnother')} variant="secondary" onPress={() => void save(true)} disabled={actions.add.isPending} />
          </View>
        </View>
      </Card>
    </Screen>
  );
}
