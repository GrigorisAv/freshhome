import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { emailSchema } from '@freshhome/shared';
import { Badge, Chip, fmtDate, Section } from '@/components/admin/AdminKit';
import { AppText, Avatar, Button, Card, InlineAlert, Screen, Segmented, TextField } from '@/components/ui';
import { familyApi } from '@/lib/adminApi';
import { householdApi } from '@/lib/api';
import { confirmAction } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { haptic } from '@/lib/haptics';
import { queryKeys, useActiveHousehold } from '@/lib/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

/** Seat meter: fill = used seats; unfilled track is a lighter step of the same hue. */
function SeatMeter({ used, limit }: { used: number; limit: number }) {
  const { colors, radius } = useTheme();
  const ratio = Math.min(1, used / Math.max(1, limit));
  const fill = ratio >= 1 ? colors.warning : colors.accent;
  const track = ratio >= 1 ? colors.warningSoft : colors.accentSoft;
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: limit, now: used }} style={{ height: 8, borderRadius: radius.pill, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: fill, borderRadius: radius.pill }} />
    </View>
  );
}

export default function Family() {
  const { t } = useTranslation();
  const { space, colors } = useTheme();
  const qc = useQueryClient();
  const me = useSession((s) => s.user);
  const { household } = useActiveHousehold();
  const isOwner = household?.role === 'OWNER';
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'MEMBER' | 'READ_ONLY'>('MEMBER');
  const [emailErr, setEmailErr] = useState<string>();
  const [notice, setNotice] = useState<string | null>(null);

  const invitations = useQuery({
    queryKey: ['invitations', household?.id],
    queryFn: () => familyApi.invitations(household!.id),
    enabled: !!household && isOwner,
  });

  const refresh = async (msg?: string) => {
    haptic.success();
    setNotice(msg ?? null);
    await Promise.all([qc.invalidateQueries({ queryKey: queryKeys.me }), qc.invalidateQueries({ queryKey: ['invitations'] })]);
  };
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: () => haptic.error() });
  const invite = useMutation({
    mutationFn: (body: { email?: string; role: 'MEMBER' | 'READ_ONLY' }) => householdApi.invite(household!.id, body),
    onSuccess: async (inv) => {
      setEmail('');
      await refresh(inv.email ? t('admin.detail.resent') : t('admin.family.codeCreated', { code: inv.code }));
      if (!inv.email) void Share.share({ message: t('profile.inviteShareMessage', { code: inv.code, link: inv.link }) });
    },
    onError: () => haptic.error(),
  });

  if (!household) return <Screen title={t('admin.family.title')} />;

  const familyPlan = household.memberLimit > 1;
  const submitInvite = () => {
    let addr: string | undefined;
    if (email.trim()) {
      const r = emailSchema.safeParse(email);
      if (!r.success) return setEmailErr(t('validation.email'));
      addr = r.data;
    }
    setEmailErr(undefined);
    invite.mutate({ email: addr, role });
  };

  const roleLabel = (r: string) => (r === 'OWNER' ? t('admin.family.roleOwner') : r === 'READ_ONLY' ? t('admin.family.roleReadOnly') : t('admin.family.roleMember'));

  return (
    <Screen title={t('admin.family.title')} subtitle={household.name} keyboard>
      {notice ? <InlineAlert tone="info" message={notice} /> : null}
      {act.error ? <InlineAlert message={errorMessage(t, act.error)} /> : null}

      <Card>
        <View style={{ gap: space.sm }}>
          <AppText variant="headline">{t('admin.family.seats', { used: household.seatsUsed, limit: household.memberLimit })}</AppText>
          <SeatMeter used={household.seatsUsed} limit={household.memberLimit} />
          <AppText variant="footnote" tone="secondary">
            {familyPlan ? t('admin.family.seatsHint') : t('admin.family.personalPlan')}
          </AppText>
          {!familyPlan && isOwner ? <Button title={t('admin.family.upgrade')} variant="secondary" size="md" fullWidth={false} onPress={() => router.push('/billing')} /> : null}
        </View>
      </Card>

      {!isOwner ? <InlineAlert tone="info" message={t('admin.family.onlyOwner')} /> : null}
      {isOwner && !familyPlan && household.members.length > 1 ? <InlineAlert tone="warning" message={t('downgrade.ownerPausedNote', { count: household.members.length - 1 })} /> : null}

      <Section title={t('admin.family.members')}>
        <Card padded={false}>
          {household.members.map((m, i) => {
            const self = m.userId === me?.id;
            return (
              <View key={m.userId} style={{ padding: space.md, gap: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <Avatar name={m.displayName} index={i} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="subheadStrong">
                      {m.displayName}
                      {self ? ` (${t('profile.you')})` : ''}
                    </AppText>
                    <Badge label={roleLabel(m.role)} tone={m.role === 'OWNER' ? 'accent' : m.role === 'READ_ONLY' ? 'neutral' : 'info'} />
                  </View>
                </View>
                {isOwner && !self && m.role !== 'OWNER' ? (
                  <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                    <Chip
                      label={m.role === 'READ_ONLY' ? t('admin.family.makeMember') : t('admin.family.makeReadOnly')}
                      selected={false}
                      onPress={() => act.mutate(() => familyApi.setRole(household.id, m.userId, m.role === 'READ_ONLY' ? 'MEMBER' : 'READ_ONLY'), { onSuccess: () => void refresh() })}
                    />
                    <Chip
                      label={t('admin.family.makeOwner')}
                      selected={false}
                      onPress={() =>
                        void confirmAction({ title: t('admin.family.makeOwnerConfirm', { name: m.displayName }), message: t('admin.family.makeOwnerBody'), confirm: t('admin.family.makeOwner'), cancel: t('common.cancel') }).then(
                          (ok) => ok && act.mutate(() => familyApi.transfer(household.id, m.userId), { onSuccess: () => void refresh() }),
                        )
                      }
                    />
                    <Chip
                      label={t('admin.family.remove')}
                      selected={false}
                      onPress={() =>
                        void confirmAction({ title: t('admin.family.removeConfirm', { name: m.displayName }), message: t('admin.family.removeBody'), confirm: t('admin.family.remove'), cancel: t('common.cancel'), destructive: true }).then(
                          (ok) => ok && act.mutate(() => familyApi.remove(household.id, m.userId), { onSuccess: () => void refresh() }),
                        )
                      }
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      </Section>

      {isOwner && familyPlan ? (
        <>
          <Section title={t('admin.family.pending')}>
            <Card>
              {invitations.data?.length === 0 ? <AppText variant="subhead" tone="secondary">{t('admin.family.noPending')}</AppText> : null}
              {invitations.data?.map((inv) => (
                <View key={inv.id} style={{ gap: space.xs, paddingVertical: space.xs }}>
                  <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
                    <AppText variant="subheadStrong">{inv.email ?? t('admin.family.linkInvite')}</AppText>
                    <Badge label={roleLabel(inv.role)} />
                  </View>
                  <AppText variant="caption" tone="tertiary">
                    {t('admin.family.expires', { date: fmtDate(inv.expiresAt) })}
                  </AppText>
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    {inv.email ? (
                      <Chip label={t('admin.family.resend')} selected={false} onPress={() => act.mutate(() => familyApi.resend(household.id, inv.id), { onSuccess: () => void refresh(t('admin.family.resent')) })} />
                    ) : null}
                    <Chip label={t('admin.family.revoke')} selected={false} onPress={() => act.mutate(() => familyApi.revoke(household.id, inv.id), { onSuccess: () => void refresh() })} />
                  </View>
                </View>
              ))}
            </Card>
          </Section>

          <Section title={t('admin.family.inviteTitle')}>
            <Card>
              <View style={{ gap: space.md }}>
                <TextField label={t('admin.family.inviteEmail')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" hint={t('admin.family.inviteEmailHint')} error={emailErr} />
                <AppText variant="footnote" tone="secondary">
                  {t('admin.family.roleLabel')}
                </AppText>
                <Segmented<'MEMBER' | 'READ_ONLY'>
                  accessibilityLabel={t('admin.family.roleLabel')}
                  value={role}
                  onChange={setRole}
                  options={[
                    { value: 'MEMBER', label: t('admin.family.roleMember') },
                    { value: 'READ_ONLY', label: t('admin.family.roleReadOnly') },
                  ]}
                />
                {invite.error ? <InlineAlert message={errorMessage(t, invite.error)} /> : null}
                <Button title={t('admin.family.send')} icon="personAdd" onPress={submitInvite} loading={invite.isPending} disabled={household.seatsUsed >= household.memberLimit} />
              </View>
            </Card>
          </Section>
        </>
      ) : null}
      <Button title={t('common.done')} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
