import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { AccessBadge } from '@/components/admin/AccessBadge';
import { Badge, Chip, fmtDate, KV, parseGreekDate, Section, useWide } from '@/components/admin/AdminKit';
import { AppText, Avatar, Button, Card, InlineAlert, Screen, Segmented, Skeleton, TextField } from '@/components/ui';
import { adminApi, type Tier } from '@/lib/adminApi';
import { confirmAction } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';

export default function AdminUserDetail() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const wide = useWide();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['admin', 'user', id], queryFn: () => adminApi.user(id!), enabled: !!id });
  const [notice, setNotice] = useState<string | null>(null);

  // Grant form
  const [tier, setTier] = useState<Tier>('PERSONAL');
  const [durable, setDurable] = useState<'permanent' | 'temporary'>('permanent');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [dateError, setDateError] = useState<string>();
  // Per-grant expiry edit
  const [editingGrant, setEditingGrant] = useState<string | null>(null);
  const [newExpiry, setNewExpiry] = useState('');

  const refresh = async (msg?: string) => {
    if (msg) setNotice(msg);
    haptic.success();
    await qc.invalidateQueries({ queryKey: ['admin'] });
  };
  const act = useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => fn(),
    onError: () => haptic.error(),
  });

  const u = q.data;
  if (q.isLoading || !u) {
    return (
      <Screen wide>
        {q.error ? <InlineAlert message={errorMessage(t, q.error)} /> : <Skeleton height={280} />}
      </Screen>
    );
  }

  const submitGrant = () => {
    let expiresAt: string | null = null;
    if (durable === 'temporary') {
      expiresAt = parseGreekDate(until);
      if (!expiresAt) return setDateError(t('admin.comp.invalidDate'));
    }
    setDateError(undefined);
    act.mutate(() => adminApi.grant(u.id, { tier, expiresAt, note: note || undefined }), { onSuccess: () => void refresh(t('admin.detail.granted')) });
  };

  const toggleSuspend = async () => {
    if (u.status === 'ACTIVE') {
      const ok = await confirmAction({
        title: t('admin.detail.suspendConfirm', { email: u.email }),
        message: t('admin.detail.suspendBody'),
        confirm: t('admin.detail.suspend'),
        cancel: t('common.cancel'),
        destructive: true,
      });
      if (!ok) return;
    }
    act.mutate(() => adminApi.setStatus(u.id, u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'), { onSuccess: () => void refresh() });
  };

  const left = (
    <View style={{ gap: space.xl, flex: 1, minWidth: 300 }}>
      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Avatar name={u.displayName} size={52} />
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="title3">{u.displayName}</AppText>
            <AppText variant="subhead" tone="secondary" selectable>
              {u.email}
            </AppText>
            <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
              <AccessBadge e={u.entitlement} />
              {u.platformRole !== 'USER' ? <Badge label={t(`admin.role.${u.platformRole}`)} tone="info" icon="shield" /> : null}
              {u.isProtected ? <Badge label={t('admin.detail.protected')} tone="info" icon="lock" /> : null}
              {u.status === 'SUSPENDED' ? <Badge label={t('admin.status.SUSPENDED')} tone="danger" icon="alert" /> : null}
            </View>
          </View>
        </View>
      </Card>

      <Section title={t('admin.detail.account')}>
        <Card>
          <KV k={t('admin.users.joined', { date: '' }).trim()} v={fmtDate(u.createdAt)} />
          <KV k={t('admin.users.lastLogin', { date: '' }).trim()} v={u.lastLoginAt ? fmtDate(u.lastLoginAt) : t('admin.users.never')} />
          <KV k={t('admin.detail.verified')} v={u.emailVerified ? t('admin.detail.yes') : t('admin.detail.no')} />
          <KV k={t('admin.detail.mfa')} v={u.mfaEnabled ? t('admin.detail.yes') : t('admin.detail.no')} />
          <KV k={t('admin.detail.access')} v={t(`admin.access.${u.entitlement.access}`)} />
        </Card>
        {!u.isProtected ? (
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button
              title={u.status === 'ACTIVE' ? t('admin.detail.suspend') : t('admin.detail.reactivate')}
              variant={u.status === 'ACTIVE' ? 'destructive' : 'secondary'}
              size="md"
              fullWidth={false}
              onPress={() => void toggleSuspend()}
            />
            <Button
              title={t('admin.detail.resend')}
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={() =>
                act.mutate(() => adminApi.resendActivation(u.id), {
                  onSuccess: (r) => void refresh((r as { emailed: boolean }).emailed ? t('admin.detail.resent') : t('admin.detail.resentNoMail')),
                })
              }
            />
          </View>
        ) : null}
      </Section>

      <Section title={t('admin.detail.households')}>
        <Card>
          {u.households.length === 0 ? <AppText variant="subhead" tone="secondary">—</AppText> : null}
          {u.households.map((h) => (
            <KV key={h.id} k={h.name} v={t(`admin.family.role${h.role === 'OWNER' ? 'Owner' : h.role === 'READ_ONLY' ? 'ReadOnly' : 'Member'}`)} />
          ))}
        </Card>
      </Section>

      <Section title={t('admin.detail.subscriptions')}>
        <Card>
          {u.subscriptions.length === 0 ? <AppText variant="subhead" tone="secondary">{t('admin.detail.noSubscriptions')}</AppText> : null}
          {u.subscriptions.map((s) => (
            <View key={s.id} style={{ gap: 4, paddingVertical: space.xs }}>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
                <AppText variant="subheadStrong">{s.plan}</AppText>
                <Badge label={t(`billing.status.${s.status as 'ACTIVE'}`)} tone={s.status === 'ACTIVE' || s.status === 'TRIALING' ? 'accent' : s.status === 'PAST_DUE' ? 'warning' : 'neutral'} />
                {s.interval ? <AppText variant="footnote" tone="secondary">{s.interval === 'YEAR' ? t('billing.yearly') : t('billing.monthly')}</AppText> : null}
              </View>
              <AppText variant="footnote" tone="secondary">
                {s.trialEnd && s.status === 'TRIALING' ? t('billing.trialEndsOn', { date: fmtDate(s.trialEnd) }) : s.currentPeriodEnd ? (s.cancelAtPeriodEnd ? t('billing.endsOn', { date: fmtDate(s.currentPeriodEnd) }) : t('billing.renewsOn', { date: fmtDate(s.currentPeriodEnd) })) : ''}
              </AppText>
              <Chip label={t('admin.detail.openStripe')} selected={false} onPress={() => void Linking.openURL(s.stripeUrl)} />
            </View>
          ))}
          {u.stripeCustomerUrl ? <Chip label={t('admin.detail.openCustomer')} selected={false} onPress={() => void Linking.openURL(u.stripeCustomerUrl!)} /> : null}
        </Card>
      </Section>
    </View>
  );

  const right = (
    <View style={{ gap: space.xl, flex: 1, minWidth: 300 }}>
      <Section title={t('admin.detail.grants')}>
        <Card>
          {u.grants.length === 0 ? <AppText variant="subhead" tone="secondary">{t('admin.detail.noGrants')}</AppText> : null}
          {u.grants.map((g) => {
            const expired = !!g.expiresAt && new Date(g.expiresAt) < new Date();
            const state = g.revokedAt ? 'grantRevoked' : expired ? 'grantExpired' : 'grantActive';
            const live = state === 'grantActive';
            return (
              <View key={g.id} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
                  <AppText variant="subheadStrong">{t(`admin.tier.${g.tier}`)}</AppText>
                  <Badge label={t(`admin.detail.${state}`)} tone={live ? 'accent' : 'neutral'} />
                </View>
                <AppText variant="footnote" tone="secondary">
                  {t('admin.detail.since', { date: fmtDate(g.startsAt) })} · {g.expiresAt ? t('billing.until', { date: fmtDate(g.expiresAt) }) : t('billing.permanent')}
                </AppText>
                {g.note ? <AppText variant="footnote">{g.note}</AppText> : null}
                {live ? (
                  <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                    <Chip label={t('admin.detail.setExpiry')} selected={editingGrant === g.id} onPress={() => setEditingGrant(editingGrant === g.id ? null : g.id)} />
                    {g.expiresAt ? <Chip label={t('admin.detail.makePermanent')} selected={false} onPress={() => act.mutate(() => adminApi.updateGrant(g.id, { expiresAt: null }), { onSuccess: () => void refresh() })} /> : null}
                    {g.tier === 'PERSONAL' ? <Chip label={t('admin.detail.upgrade')} selected={false} onPress={() => act.mutate(() => adminApi.updateGrant(g.id, { tier: 'FAMILY' }), { onSuccess: () => void refresh() })} /> : null}
                    {!u.isProtected ? (
                      <Chip
                        label={t('admin.detail.revoke')}
                        selected={false}
                        onPress={() =>
                          void confirmAction({ title: t('admin.detail.revokeConfirm'), message: t('admin.detail.revokeBody'), confirm: t('admin.detail.revoke'), cancel: t('common.cancel'), destructive: true }).then(
                            (ok) => ok && act.mutate(() => adminApi.revokeGrant(g.id), { onSuccess: () => void refresh() }),
                          )
                        }
                      />
                    ) : null}
                  </View>
                ) : null}
                {editingGrant === g.id ? (
                  <View style={{ gap: space.sm }}>
                    <TextField label={t('admin.comp.expiresAt')} value={newExpiry} onChangeText={setNewExpiry} placeholder="31/12/2027" keyboardType="numbers-and-punctuation" />
                    <Button
                      title={t('common.save')}
                      size="md"
                      onPress={() => {
                        const iso = parseGreekDate(newExpiry);
                        if (!iso) return setNotice(t('admin.comp.invalidDate'));
                        act.mutate(() => adminApi.updateGrant(g.id, { expiresAt: iso }), {
                          onSuccess: () => {
                            setEditingGrant(null);
                            setNewExpiry('');
                            void refresh();
                          },
                        });
                      }}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      </Section>

      {u.platformRole !== 'SUPER_ADMIN' ? (
        <Section title={t('admin.detail.grantTitle')} note={u.subscriptions.some((s) => ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(s.status)) ? t('admin.detail.grantStripeNote') : undefined}>
          <Card>
            <View style={{ gap: space.md }}>
              <Segmented<Tier>
                accessibilityLabel={t('admin.comp.tier')}
                value={tier}
                onChange={setTier}
                options={[
                  { value: 'PERSONAL', label: t('admin.tier.PERSONAL') },
                  { value: 'FAMILY', label: t('admin.tier.FAMILY') },
                ]}
              />
              <Segmented<'permanent' | 'temporary'>
                accessibilityLabel={t('admin.comp.duration')}
                value={durable}
                onChange={setDurable}
                options={[
                  { value: 'permanent', label: t('admin.comp.permanent') },
                  { value: 'temporary', label: t('admin.comp.temporary') },
                ]}
              />
              {durable === 'temporary' ? <TextField label={t('admin.comp.expiresAt')} value={until} onChangeText={setUntil} placeholder="31/12/2027" error={dateError} /> : null}
              <TextField label={t('admin.comp.note')} value={note} onChangeText={setNote} />
              <Button title={t('admin.detail.grantAction')} onPress={submitGrant} loading={act.isPending} />
            </View>
          </Card>
        </Section>
      ) : null}
      <Button title={t('admin.detail.viewAudit')} variant="ghost" onPress={() => router.push(`/admin/audit?user=${u.id}` as never)} />
    </View>
  );

  return (
    <Screen wide title={u.displayName}>
      {notice ? <InlineAlert tone="info" message={notice} /> : null}
      {act.error ? <InlineAlert message={errorMessage(t, act.error)} /> : null}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.xl, alignItems: 'flex-start' }}>
        {left}
        {right}
      </View>
    </Screen>
  );
}
