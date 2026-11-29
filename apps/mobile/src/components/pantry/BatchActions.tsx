import type { BatchDto, DiscardReasonDto, ExpirationDateType, StorageLocationDto } from '@freshhome/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { AppText, Button } from '@/components/ui';
import { isoToInput, locationLabel, parseDateInput, type usePantryActions } from '@/lib/inventory';
import { newId } from '@/lib/lists';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';
import { ExpiryInput } from './ExpiryInput';

type Mode = 'main' | 'discard' | 'date' | 'move';
const REASONS: DiscardReasonDto[] = ['EXPIRED', 'SPOILED', 'NOT_LIKED', 'OTHER'];

/** Inline panel under a batch: the few things people actually do with food at home. */
export function BatchActions({ batch, locations, today, actions, onDone }: { batch: BatchDto; locations: StorageLocationDto[]; today: string; actions: ReturnType<typeof usePantryActions>; onDone: () => void }) {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const [mode, setMode] = useState<Mode>(batch.expirationPending ? 'date' : 'main');
  const [date, setDate] = useState(isoToInput(batch.expiresOn));
  const [type, setType] = useState<ExpirationDateType>(batch.expirationType);
  const [dateErr, setDateErr] = useState<string>();

  const saveDate = () => {
    const iso = parseDateInput(date);
    if (iso === 'invalid') return setDateErr(t('pantry.dateInvalid'));
    actions.update.mutate({ batch, patch: { expiresOn: iso, expirationType: iso ? type : 'UNSPECIFIED' } });
    onDone();
  };

  return (
    <View style={{ gap: space.md, padding: space.lg, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, marginHorizontal: space.sm, marginBottom: space.sm }}>
      {mode === 'main' ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {batch.quantity > 1 ? (
              <Button
                title={t('pantry.actions.useOne')}
                size="md"
                fullWidth={false}
                variant="secondary"
                onPress={() => {
                  haptic.tap();
                  actions.consume.mutate({ batch, quantity: 1, operationId: newId() });
                }}
              />
            ) : null}
            <Button
              title={t('pantry.actions.useAll')}
              icon="check"
              size="md"
              fullWidth={false}
              onPress={() => {
                haptic.success();
                actions.consume.mutate({ batch, operationId: newId() });
                onDone();
              }}
            />
            <Button title={t('pantry.actions.discard')} icon="trash" size="md" fullWidth={false} variant="ghost" onPress={() => setMode('discard')} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Chip label={t('pantry.actions.setDate')} selected={false} onPress={() => setMode('date')} />
            <Chip label={t('pantry.actions.move')} selected={false} onPress={() => setMode('move')} />
            {!batch.openedOn ? <Chip label={t('pantry.actions.markOpened')} selected={false} onPress={() => actions.update.mutate({ batch, patch: { openedOn: today } })} /> : null}
          </View>
        </>
      ) : null}

      {mode === 'discard' ? (
        <View style={{ gap: space.sm }}>
          <AppText variant="subheadStrong">{t('pantry.discardTitle')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {REASONS.map((r) => (
              <Chip
                key={r}
                label={t(`pantry.reasons.${r}`)}
                selected={false}
                onPress={() => {
                  actions.discard.mutate({ batch, reason: r, operationId: newId() });
                  onDone();
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      {mode === 'date' ? (
        <View style={{ gap: space.md }}>
          <ExpiryInput value={date} onChange={(v) => { setDate(v); setDateErr(undefined); }} type={type} onTypeChange={setType} error={dateErr} autoFocus onSubmit={saveDate} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button title={t('pantry.save')} size="md" fullWidth={false} onPress={saveDate} />
            {batch.expirationPending ? (
              <Button
                title={t('pantry.noExpiration')}
                size="md"
                variant="ghost"
                fullWidth={false}
                onPress={() => {
                  actions.update.mutate({ batch, patch: { noExpiration: true } });
                  onDone();
                }}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {mode === 'move' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {locations.map((l) => (
            <Chip
              key={l.id}
              label={locationLabel(t, l)}
              selected={l.id === batch.storageLocationId}
              onPress={() => {
                if (l.id !== batch.storageLocationId) actions.update.mutate({ batch, patch: { storageLocationId: l.id } });
                onDone();
              }}
            />
          ))}
        </View>
      ) : null}

      {mode !== 'main' && !batch.expirationPending ? <Button title={t('pantry.actions.back')} variant="ghost" size="md" fullWidth={false} onPress={() => setMode('main')} /> : null}
      {mode === 'date' && batch.expirationPending ? <Button title={t('pantry.actions.close')} variant="ghost" size="md" fullWidth={false} onPress={() => setMode('main')} /> : null}
    </View>
  );
}
