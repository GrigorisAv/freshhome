import type { ListItemDto, UpdateItemInput } from '@freshhome/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { AppText, Button, Icon, TextField } from '@/components/ui';
import { parsePriceInput } from '@/lib/lists';
import { useTheme } from '@/theme/theme';

const UNITS: ListItemDto['unit'][] = ['PIECE', 'PACK', 'KG', 'G', 'L', 'ML', 'BOTTLE', 'CARTON', 'CAN', 'JAR'];
const centsToInput = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));

/** Inline editor: quantity stepper, unit, estimated price, note, delete. */
export function ItemEditor({ item, onSave, onDelete, onClose }: { item: ListItemDto; onSave: (patch: UpdateItemInput) => void; onDelete: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.quantity);
  const [unit, setUnit] = useState(item.unit);
  const [price, setPrice] = useState(centsToInput(item.estimatedPriceCents));
  const [note, setNote] = useState(item.note ?? '');
  const [priceErr, setPriceErr] = useState<string>();
  const step = unit === 'KG' || unit === 'L' ? 0.5 : unit === 'G' || unit === 'ML' ? 100 : 1;

  const save = () => {
    const cents = parsePriceInput(price);
    if (cents === undefined) return setPriceErr(t('admin.plans.invalidAmount'));
    const patch: UpdateItemInput = {};
    if (name.trim() && name.trim() !== item.name) patch.name = name.trim();
    if (qty !== item.quantity) patch.quantity = qty;
    if (unit !== item.unit) patch.unit = unit;
    if (cents !== item.estimatedPriceCents) patch.estimatedPriceCents = cents;
    if ((note.trim() || null) !== item.note) patch.note = note.trim() || null;
    if (Object.keys(patch).length) onSave(patch);
    onClose();
  };

  const StepBtn = ({ icon, onPress, label }: { icon: 'add' | 'back'; onPress: () => void; label: string }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.surfacePressed : colors.surfaceMuted })}
    >
      {icon === 'add' ? <Icon name="add" size={20} /> : <AppText variant="title3">−</AppText>}
    </Pressable>
  );

  return (
    <View style={{ gap: space.md, padding: space.lg, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, marginHorizontal: space.sm, marginBottom: space.sm }}>
      <TextField label={t('lists.itemName')} value={name} onChangeText={setName} maxLength={120} />
      <View style={{ gap: space.xs }}>
        <AppText variant="footnote" tone="secondary">
          {t('lists.quantity')}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <StepBtn icon="back" label="−" onPress={() => setQty((q) => Math.max(step, Math.round((q - step) * 1000) / 1000))} />
          <AppText variant="title3" style={{ minWidth: 48, textAlign: 'center', fontVariant: ['tabular-nums'] }} accessibilityLiveRegion="polite">
            {new Intl.NumberFormat('el-GR', { maximumFractionDigits: 3 }).format(qty)}
          </AppText>
          <StepBtn icon="add" label="+" onPress={() => setQty((q) => Math.round((q + step) * 1000) / 1000)} />
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <AppText variant="footnote" tone="secondary">
          {t('lists.unitLabel')}
        </AppText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {UNITS.map((u) => (
            <Pressable
              key={u}
              accessibilityRole="radio"
              accessibilityState={{ selected: unit === u }}
              onPress={() => setUnit(u)}
              style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: unit === u ? colors.accent : colors.surface }}
            >
              <AppText variant="subhead" style={{ color: unit === u ? colors.onAccent : colors.text }}>
                {t(`lists.units.${u}`)}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <TextField label={t('lists.estimatedPrice')} value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder={t('lists.pricePlaceholder')} error={priceErr} />
      <TextField label={t('lists.note')} value={note} onChangeText={setNote} maxLength={280} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button title={t('lists.save')} size="md" onPress={save} />
        </View>
        <Button title={t('lists.delete')} size="md" variant="destructive" fullWidth={false} icon="trash" onPress={onDelete} />
      </View>
    </View>
  );
}
