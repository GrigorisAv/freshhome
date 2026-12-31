import { router } from 'expo-router';
import { LEGAL_OPERATOR_FIELDS, LEGAL_REQUIRED_FIELDS } from '@freshhome/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch, View } from 'react-native';
import { Section } from '@/components/admin/AdminKit';
import { AppText, Button, Card, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { useBillingEnabled } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === 'string' ? v : '');

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const { colors, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body">{label}</AppText>
        <AppText variant="footnote" tone="secondary">
          {hint}
        </AppText>
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: colors.surfaceMuted }} />
    </View>
  );
}

export default function AdminSettings() {
  const billingEnabled = useBillingEnabled();
  const { t } = useTranslation();
  const { space } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: adminApi.settings });
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [registrationOpen, setRegistrationOpen] = useState(true);
  const [announcement, setAnnouncement] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  // Business details used in the Terms and Privacy policy (filled in by the operator, never invented).
  const [legal, setLegal] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!q.data) return;
    const s = q.data;
    setMaintenance(obj(s['maintenance'])['enabled'] === true);
    setMaintenanceMessage(str(obj(s['maintenance'])['message']));
    // Unset means the server default: invite-only for a private app, open when subscriptions are on.
    const open = obj(s['registration'])['open'];
    setRegistrationOpen(typeof open === 'boolean' ? open : billingEnabled === true);
    setAnnouncement(str(obj(s['announcement'])['text']));
    setSupportEmail(str(obj(s['support'])['email']));
    setLegal(Object.fromEntries(LEGAL_OPERATOR_FIELDS.map((k) => [k, str(obj(s['legal'])[k])])));
  }, [q.data, billingEnabled]);

  const save = useMutation({
    mutationFn: async () => {
      await adminApi.setSetting('maintenance', { enabled: maintenance, message: maintenanceMessage });
      await adminApi.setSetting('registration', { open: registrationOpen });
      await adminApi.setSetting('announcement', { text: announcement.trim() });
      await adminApi.setSetting('support', { email: supportEmail.trim() });
      await adminApi.setSetting('legal', { ...obj(q.data?.['legal']), ...Object.fromEntries(LEGAL_OPERATOR_FIELDS.map((k) => [k, (legal[k] ?? '').trim()])) });
    },
    onSuccess: async () => {
      haptic.success();
      await qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await qc.invalidateQueries({ queryKey: ['app-config'] });
      await qc.invalidateQueries({ queryKey: ['legal-info'] });
    },
    onError: () => haptic.error(),
  });

  const missingLegal = LEGAL_REQUIRED_FIELDS.filter((k) => !(legal[k] ?? '').trim());

  if (q.isLoading) return <Screen wide title={t('admin.nav.settings')}><Skeleton height={300} /></Screen>;

  return (
    <Screen wide title={t('admin.nav.settings')} subtitle={t('admin.settings.intro')} keyboard>
      {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : null}
      <View style={{ maxWidth: 640, gap: space.xl }}>
        <Section title={t('admin.nav.settings')}>
          <Card>
            <View style={{ gap: space.md }}>
              <ToggleRow label={t('admin.settings.maintenance')} hint={t('admin.settings.maintenanceHint')} value={maintenance} onChange={setMaintenance} />
              {maintenance ? <TextField label={t('admin.settings.maintenanceMessage')} value={maintenanceMessage} onChangeText={setMaintenanceMessage} /> : null}
              <ToggleRow label={t('admin.settings.registration')} hint={t('admin.settings.registrationHint')} value={registrationOpen} onChange={setRegistrationOpen} />
            </View>
          </Card>
        </Section>
        <Section title={t('admin.settings.announcement')} note={t('admin.settings.announcementHint')}>
          <TextField label={t('admin.settings.announcement')} value={announcement} onChangeText={setAnnouncement} multiline maxLength={280} />
        </Section>
        <Section title={t('admin.settings.supportEmail')}>
          <TextField label={t('admin.settings.supportEmail')} value={supportEmail} onChangeText={setSupportEmail} autoCapitalize="none" keyboardType="email-address" />
        </Section>
        <Section title={t('legal.section')} note={t('admin.settings.legalNote')}>
          {missingLegal.length ? <InlineAlert tone="warning" message={`${t('legal.incompleteTitle')}: ${missingLegal.map((k) => t(`admin.settings.legalFields.${k}`)).join(', ')}`} /> : null}
          {LEGAL_OPERATOR_FIELDS.map((k) => (
            <TextField key={k} label={`${t(`admin.settings.legalFields.${k}`)}${(LEGAL_REQUIRED_FIELDS as readonly string[]).includes(k) ? ' *' : ''}`} value={legal[k] ?? ''} onChangeText={(v) => setLegal((l) => ({ ...l, [k]: v }))} autoCapitalize={k === 'email' || k === 'dpoEmail' ? 'none' : 'sentences'} keyboardType={k === 'email' || k === 'dpoEmail' ? 'email-address' : 'default'} maxLength={300} />
          ))}
          <AppText variant="footnote" tone="accent" accessibilityRole="link" onPress={() => router.push('/legal/terms' as never)}>
            {t('legal.terms')} · {t('legal.privacy')}
          </AppText>
        </Section>
        {save.isSuccess ? <InlineAlert tone="info" message={t('admin.settings.saved')} /> : null}
        {save.error ? <InlineAlert message={errorMessage(t, save.error)} /> : null}
        <Button title={t('admin.settings.save')} onPress={() => save.mutate()} loading={save.isPending} />
      </View>
    </Screen>
  );
}
