import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { emailSchema } from '@freshhome/shared';
import { parseGreekDate } from '@/components/admin/AdminKit';
import { AppText, Button, Card, Icon, InlineAlert, Screen, Segmented, TextField } from '@/components/ui';
import { adminApi, type Tier } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';

export default function AdminComplimentary() {
  const { t } = useTranslation();
  const { colors, space } = useTheme();
  const qc = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [tier, setTier] = useState<Tier>('FAMILY');
  const [durable, setDurable] = useState<'permanent' | 'temporary'>('permanent');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [sendInvite, setSendInvite] = useState(true);
  const [locale, setLocale] = useState<'el' | 'en'>('el');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: adminApi.createComplimentary,
    onSuccess: async () => {
      haptic.success();
      await qc.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: () => haptic.error(),
  });

  const submit = () => {
    const e: Record<string, string> = {};
    if (!fullName.trim()) e['fullName'] = t('validation.required');
    const em = emailSchema.safeParse(email);
    if (!em.success) e['email'] = t('validation.email');
    let expiresAt: string | null = null;
    if (durable === 'temporary') {
      expiresAt = parseGreekDate(until);
      if (!expiresAt) e['until'] = t('admin.comp.invalidDate');
    }
    setErrors(e);
    if (Object.keys(e).length || !em.success) return;
    create.mutate({ fullName: fullName.trim(), email: em.data, tier, expiresAt, note: note || undefined, sendInvite, locale });
  };

  if (create.isSuccess) {
    return (
      <Screen wide title={t('admin.nav.complimentary')}>
        <InlineAlert tone="info" message={create.data.emailed || !sendInvite ? t('admin.comp.created') : t('admin.comp.createdNoMail')} />
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button title={t('admin.comp.viewUser')} fullWidth={false} onPress={() => router.push(`/admin/users/${create.data.userId}` as never)} />
          <Button
            title={t('admin.comp.create')}
            variant="secondary"
            fullWidth={false}
            onPress={() => {
              create.reset();
              setFullName('');
              setEmail('');
              setNote('');
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen wide title={t('admin.comp.title')} subtitle={t('admin.comp.body')} keyboard>
      <Card style={{ maxWidth: 560 }}>
        <View style={{ gap: space.md }}>
          <TextField label={t('admin.comp.fullName')} value={fullName} onChangeText={setFullName} error={errors['fullName']} autoComplete="off" />
          <TextField label={t('admin.comp.email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" error={errors['email']} autoComplete="off" />
          <AppText variant="footnote" tone="secondary">
            {t('admin.comp.tier')}
          </AppText>
          <Segmented<Tier>
            accessibilityLabel={t('admin.comp.tier')}
            value={tier}
            onChange={setTier}
            options={[
              { value: 'PERSONAL', label: t('admin.tier.PERSONAL') },
              { value: 'FAMILY', label: t('admin.tier.FAMILY') },
            ]}
          />
          <AppText variant="footnote" tone="secondary">
            {t('admin.comp.duration')}
          </AppText>
          <Segmented<'permanent' | 'temporary'>
            accessibilityLabel={t('admin.comp.duration')}
            value={durable}
            onChange={setDurable}
            options={[
              { value: 'permanent', label: t('admin.comp.permanent') },
              { value: 'temporary', label: t('admin.comp.temporary') },
            ]}
          />
          {durable === 'temporary' ? <TextField label={t('admin.comp.expiresAt')} value={until} onChangeText={setUntil} placeholder="31/12/2027" error={errors['until']} /> : null}
          <TextField label={t('admin.comp.note')} value={note} onChangeText={setNote} multiline />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: sendInvite }}
            onPress={() => setSendInvite((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 }}
          >
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: sendInvite ? colors.accent : colors.textTertiary, backgroundColor: sendInvite ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {sendInvite ? <Icon name="checkSmall" size={14} color={colors.onAccent} weight="bold" /> : null}
            </View>
            <AppText variant="subhead">{t('admin.comp.sendInvite')}</AppText>
          </Pressable>
          {sendInvite ? (
            <Segmented<'el' | 'en'>
              accessibilityLabel={t('admin.comp.language')}
              value={locale}
              onChange={setLocale}
              options={[
                { value: 'el', label: t('languages.el') },
                { value: 'en', label: t('languages.en') },
              ]}
            />
          ) : null}
          {create.error ? <InlineAlert message={errorMessage(t, create.error)} /> : null}
          <Button title={t('admin.comp.create')} onPress={submit} loading={create.isPending} />
        </View>
      </Card>
      <AppText variant="footnote" tone="secondary">
        {t('admin.comp.existingHint')}
      </AppText>
    </Screen>
  );
}
