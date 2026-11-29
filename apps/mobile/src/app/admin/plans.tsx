import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Badge, Chip, Section } from '@/components/admin/AdminKit';
import { AppText, Button, Card, InlineAlert, Screen, Segmented, Skeleton, TextField } from '@/components/ui';
import { adminApi, type AdminPlan } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';

function PriceRow({ price, onSaved }: { price: AdminPlan['prices'][number]; onSaved: () => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [stripeId, setStripeId] = useState(price.stripePriceId ?? '');
  const [err, setErr] = useState<string>();
  const save = useMutation({ mutationFn: (v: string | null) => adminApi.updatePrice(price.id, { stripePriceId: v }), onSuccess: onSaved });
  return (
    <View style={{ gap: space.sm, paddingVertical: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <AppText variant="subheadStrong">
          {formatCurrency(price.amountCents, price.currency)} {price.interval === 'YEAR' ? t('billing.perYear') : t('billing.perMonth')}
        </AppText>
        <Badge label={`v${price.version} · ${price.isActive ? t('admin.plans.current') : t('admin.plans.previous')}`} tone={price.isActive ? 'accent' : 'neutral'} />
        <Badge label={t('admin.plans.trial', { days: price.trialDays })} />
      </View>
      {!price.stripePriceId ? <AppText variant="footnote" tone="warning">{t('admin.plans.notLinked')}</AppText> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('admin.plans.stripePrice')} value={stripeId} onChangeText={setStripeId} autoCapitalize="none" autoCorrect={false} placeholder="price_…" error={err} />
        </View>
        <Button
          title={t('admin.plans.save')}
          size="md"
          fullWidth={false}
          loading={save.isPending}
          onPress={() => {
            const v = stripeId.trim();
            if (v && !/^price_[A-Za-z0-9]+$/.test(v)) return setErr(t('admin.plans.invalidPriceId'));
            setErr(undefined);
            save.mutate(v || null);
          }}
        />
      </View>
      {save.error ? <InlineAlert message={errorMessage(t, save.error)} /> : null}
    </View>
  );
}

function NewPrice({ plan, onSaved }: { plan: AdminPlan; onSaved: () => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [interval, setInterval_] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [amount, setAmount] = useState('');
  const [trial, setTrial] = useState('14');
  const [err, setErr] = useState<string>();
  const create = useMutation({ mutationFn: adminApi.createPrice, onSuccess: onSaved });
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="subheadStrong">{t('admin.plans.newVersion')}</AppText>
      <Segmented<'MONTH' | 'YEAR'>
        accessibilityLabel={t('admin.plans.newVersion')}
        value={interval}
        onChange={setInterval_}
        options={[
          { value: 'MONTH', label: t('admin.plans.monthly') },
          { value: 'YEAR', label: t('admin.plans.yearly') },
        ]}
      />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <TextField label={t('admin.plans.amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="4,99" error={err} />
        </View>
        <View style={{ width: 120 }}>
          <TextField label={t('admin.plans.trialDays')} value={trial} onChangeText={(v) => setTrial(v.replace(/\D/g, ''))} keyboardType="number-pad" />
        </View>
      </View>
      {create.error ? <InlineAlert message={errorMessage(t, create.error)} /> : null}
      <Button
        title={t('admin.plans.createVersion')}
        variant="secondary"
        loading={create.isPending}
        onPress={() => {
          const cents = Math.round(Number(amount.replace(',', '.')) * 100);
          if (!Number.isFinite(cents) || cents <= 0) return setErr(t('admin.plans.invalidAmount'));
          setErr(undefined);
          create.mutate({ planId: plan.id, interval, amountCents: cents, trialDays: Number(trial || '0') });
        }}
      />
    </View>
  );
}

export default function AdminPlans() {
  const { t, i18n } = useTranslation();
  const { space } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'plans'], queryFn: adminApi.plans });
  const [saved, setSaved] = useState(false);
  const onSaved = () => {
    haptic.success();
    setSaved(true);
    void qc.invalidateQueries({ queryKey: ['admin', 'plans'] });
    void qc.invalidateQueries({ queryKey: ['plans'] });
  };
  const toggle = useMutation({ mutationFn: (v: { id: string; body: { isActive?: boolean; isPublic?: boolean } }) => adminApi.updatePlan(v.id, v.body), onSuccess: onSaved });

  return (
    <Screen wide title={t('admin.nav.plans')} subtitle={t('admin.plans.intro')} keyboard>
      {saved ? <InlineAlert tone="info" message={t('admin.plans.saved')} /> : null}
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      {q.isLoading ? <Skeleton height={300} /> : null}
      {q.data?.map((plan) => (
        <Section key={plan.id} title={i18n.language === 'en' ? plan.nameEn : plan.nameEl}>
          <Card>
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
                <Badge label={plan.code} tone="info" />
                <Badge label={plan.isPublic ? t('admin.plans.public') : t('admin.plans.hidden')} />
                <Badge label={plan.isActive ? t('admin.plans.available') : t('admin.plans.unavailable')} tone={plan.isActive ? 'accent' : 'warning'} />
                <Badge label={t('admin.plans.memberLimit', { count: plan.memberLimit })} />
                <Badge label={t('admin.plans.subscribers', { count: plan._count.subscriptions })} />
              </View>
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                <Chip label={plan.isActive ? t('admin.plans.makeUnavailable') : t('admin.plans.makeAvailable')} selected={false} onPress={() => toggle.mutate({ id: plan.id, body: { isActive: !plan.isActive } })} />
                <Chip label={plan.isPublic ? t('admin.plans.makeHidden') : t('admin.plans.makePublic')} selected={false} onPress={() => toggle.mutate({ id: plan.id, body: { isPublic: !plan.isPublic } })} />
              </View>
              {plan.prices.map((p) => (
                <PriceRow key={p.id} price={p} onSaved={onSaved} />
              ))}
              <NewPrice plan={plan} onSaved={onSaved} />
            </View>
          </Card>
        </Section>
      ))}
    </Screen>
  );
}
