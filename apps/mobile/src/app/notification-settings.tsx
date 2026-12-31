import type { NotificationSettingsDto } from '@freshhome/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch, View } from 'react-native';
import { Chip } from '@/components/admin/AdminKit';
import { toast } from '@/components/Toaster';
import { AppText, Button, Card, InlineAlert, ListGroup, Screen, Skeleton, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { disablePushOnThisDevice, enablePush, notificationSettingsApi, pushState, type PushState } from '@/lib/push';
import { useActiveHousehold, useBillingEnabled } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

const DAYS = [7, 3, 1, 0] as const;
const TIMES = ['08:00', '09:00', '12:00', '18:00', '20:00'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { colors, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body">{label}</AppText>
        {hint ? (
          <AppText variant="footnote" tone="secondary">
            {hint}
          </AppText>
        ) : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: colors.surfaceMuted }} thumbColor={colors.surface} />
    </View>
  );
}

export default function NotificationSettings() {
  const billingEnabled = useBillingEnabled() === true;
  const { t } = useTranslation();
  const { space } = useTheme();
  const qc = useQueryClient();
  const { household } = useActiveHousehold();
  const q = useQuery({ queryKey: ['notification-settings', household?.id], queryFn: () => notificationSettingsApi.get(household!.id), enabled: !!household });
  const [form, setForm] = useState<NotificationSettingsDto | null>(null);
  const [quietOn, setQuietOn] = useState(true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);
  const [push, setPush] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (q.data && !form) {
      setForm(q.data);
      setQuietOn(!!q.data.quietHoursStart);
    }
  }, [q.data, form]);
  useEffect(() => {
    void pushState().then(setPush);
  }, []);

  if (!form) return <Screen title={t('reminders.title')}>{q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={300} />}</Screen>;
  const set = (patch: Partial<NotificationSettingsDto>) => setForm({ ...form, ...patch });

  const save = async () => {
    const e: Record<string, string | undefined> = {};
    if (form.expiryRemindersOn && !form.reminderDays.length) e.days = t('reminders.daysNone');
    if (!TIME_RE.test(form.digestTime)) e.time = t('reminders.timeInvalid');
    if (quietOn && !TIME_RE.test(form.quietHoursStart ?? '')) e.from = t('reminders.timeInvalid');
    if (quietOn && !TIME_RE.test(form.quietHoursEnd ?? '')) e.to = t('reminders.timeInvalid');
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setSaving(true);
    try {
      const saved = await notificationSettingsApi.save({
        householdId: form.householdId,
        expiryRemindersOn: form.expiryRemindersOn,
        reminderDays: form.reminderDays,
        digestTime: form.digestTime,
        lowStockOn: form.lowStockOn,
        quietHoursStart: quietOn ? form.quietHoursStart : null,
        quietHoursEnd: quietOn ? form.quietHoursEnd : null,
      });
      setForm(saved);
      qc.setQueryData(['notification-settings', household?.id], saved);
      toast({ message: t('reminders.saved') });
    } catch (err) {
      toast({ message: errorMessage(t, err) });
    } finally {
      setSaving(false);
    }
  };

  const pushMessage =
    push === 'ios-needs-install'
      ? t('reminders.push.iosInstall')
      : push === 'unsupported'
        ? t('reminders.push.unsupported')
        : push === 'denied'
          ? t('reminders.push.denied')
          : !form.push.configured
            ? t('reminders.push.notConfigured')
            : push === 'enabled'
              ? t('reminders.push.enabled')
              : t('reminders.push.available');

  return (
    <Screen title={t('reminders.title')} keyboard>
      <AppText variant="subhead" tone="secondary">
        {t('reminders.intro')}
      </AppText>

      <ListGroup title={t('reminders.device')}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <AppText variant="subhead">{pushMessage}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {push === 'available' && form.push.configured && form.push.publicKey ? (
              <Button
                title={t('reminders.push.enable')}
                icon="bell"
                size="md"
                fullWidth={false}
                loading={pushBusy}
                onPress={async () => {
                  setPushBusy(true);
                  try {
                    setPush(await enablePush(form.push.publicKey!));
                  } catch (err) {
                    toast({ message: errorMessage(t, err) });
                  } finally {
                    setPushBusy(false);
                  }
                }}
              />
            ) : null}
            {push === 'enabled' ? (
              <>
                <Button
                  title={t('reminders.push.test')}
                  size="md"
                  variant="secondary"
                  fullWidth={false}
                  onPress={async () => {
                    const r = await notificationSettingsApi.test();
                    toast({ message: r.sent ? t('reminders.push.testSent') : t('reminders.push.testNone') });
                  }}
                />
                <Button
                  title={t('reminders.push.disable')}
                  size="md"
                  variant="ghost"
                  fullWidth={false}
                  onPress={async () => {
                    await disablePushOnThisDevice();
                    setPush(await pushState());
                  }}
                />
              </>
            ) : null}
            {push === 'ios-needs-install' ? <Button title={t('reminders.push.howToInstall')} size="md" variant="secondary" fullWidth={false} onPress={() => router.push('/install')} /> : null}
          </View>
        </View>
      </ListGroup>

      <ListGroup title={t('reminders.expiry')}>
        <View style={{ padding: space.lg, gap: space.lg }}>
          <Toggle label={t('reminders.expiryOn')} hint={t('reminders.expiryHint')} value={form.expiryRemindersOn} onChange={(v) => set({ expiryRemindersOn: v })} />
          {form.expiryRemindersOn ? (
            <>
              <View style={{ gap: space.xs }}>
                <AppText variant="footnote" tone="secondary">
                  {t('reminders.days')}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {DAYS.map((d) => (
                    <Chip
                      key={d}
                      label={t(`reminders.day.${d}`)}
                      selected={form.reminderDays.includes(d)}
                      onPress={() => set({ reminderDays: form.reminderDays.includes(d) ? form.reminderDays.filter((x) => x !== d) : [...form.reminderDays, d].sort((a, b) => b - a) })}
                    />
                  ))}
                </View>
                {errors.days ? (
                  <AppText variant="footnote" tone="danger">
                    {errors.days}
                  </AppText>
                ) : null}
              </View>
              <View style={{ gap: space.xs }}>
                <AppText variant="footnote" tone="secondary">
                  {t('reminders.time')}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {TIMES.map((tm) => (
                    <Chip key={tm} label={tm} selected={form.digestTime === tm} onPress={() => set({ digestTime: tm })} />
                  ))}
                </View>
                <View style={{ maxWidth: 160 }}>
                  <TextField label={t('reminders.time')} hint={t('reminders.timeHint', { tz: form.timezone })} value={form.digestTime} onChangeText={(v) => set({ digestTime: v })} error={errors.time} maxLength={5} keyboardType="numbers-and-punctuation" />
                </View>
              </View>
              <Toggle label={t('reminders.lowStock')} value={form.lowStockOn} onChange={(v) => set({ lowStockOn: v })} />
            </>
          ) : null}
        </View>
      </ListGroup>

      <ListGroup title={t('reminders.quiet')}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Toggle
            label={t('reminders.quietOn')}
            hint={t('reminders.quietHint')}
            value={quietOn}
            onChange={(v) => {
              setQuietOn(v);
              if (v && !form.quietHoursStart) set({ quietHoursStart: '22:00', quietHoursEnd: '08:00' });
            }}
          />
          {quietOn ? (
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <TextField label={t('reminders.quietFrom')} value={form.quietHoursStart ?? ''} onChangeText={(v) => set({ quietHoursStart: v })} error={errors.from} maxLength={5} keyboardType="numbers-and-punctuation" />
              </View>
              <View style={{ flex: 1 }}>
                <TextField label={t('reminders.quietTo')} value={form.quietHoursEnd ?? ''} onChangeText={(v) => set({ quietHoursEnd: v })} error={errors.to} maxLength={5} keyboardType="numbers-and-punctuation" />
              </View>
            </View>
          ) : null}
        </View>
      </ListGroup>

      {billingEnabled ? (
        <Card tone="muted">
          <AppText variant="footnote" tone="secondary">
            {t('reminders.trialNote')}
          </AppText>
        </Card>
      ) : null}
      <Button title={t('reminders.save')} onPress={() => void save()} loading={saving} />
    </Screen>
  );
}
