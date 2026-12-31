import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';
import type { BillingIntervalDto, PublicPlanDto } from '@freshhome/shared';
import { JoinHouseholdForm } from '@/components/JoinHouseholdForm';
import { PausedFamilyCard } from '@/components/PausedFamilyCard';
import { AppText, Button, Card, EmptyState, Icon, InlineAlert, Screen, Segmented, Skeleton } from '@/components/ui';
import { billingApi } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { queryKeys, useActiveHousehold, useBillingEnabled, useMe } from '@/lib/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme/theme';

const DAY = 86_400_000;
const fmtDate = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);

/**
 * Plan selection + 14-day trial (no dark patterns: full disclosure, explicit unticked consent,
 * visible cancellation), and subscription status / Customer Portal for subscribers.
 * Access is granted only by the server after Stripe's webhook — never by the redirect.
 */
/** With subscriptions switched off (private app) there is nothing to buy: go home instead. */
export default function Billing() {
  const billingEnabled = useBillingEnabled();
  if (billingEnabled === false) return <Redirect href="/" />;
  if (billingEnabled === undefined) return null;
  return <BillingScreen />;
}

function BillingScreen() {
  const { t, i18n } = useTranslation();
  const { colors, space, radius } = useTheme();
  const qc = useQueryClient();
  const { checkout } = useLocalSearchParams<{ checkout?: string }>();
  const me = useMe();
  const signOut = useSession((s) => s.signOut);
  const user = useSession((s) => s.user);
  const tz = user?.timezone ?? 'Europe/Athens';
  const locale = i18n.language === 'en' ? 'en' : 'el';

  const status = useQuery({ queryKey: ['billing-status'], queryFn: billingApi.status });
  const plans = useQuery({ queryKey: ['plans', locale], queryFn: () => billingApi.plans(locale) });
  const [interval, setBillingInterval] = useState<BillingIntervalDto>('YEAR');
  const [selected, setSelected] = useState<string>('FAMILY');
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);

  const ent = me.data?.entitlement;
  const { household: activeHousehold } = useActiveHousehold();

  // After returning from Stripe Checkout, poll briefly until the webhook has updated access.
  useEffect(() => {
    if (checkout !== 'success') return;
    const id = setInterval(() => void qc.invalidateQueries({ queryKey: queryKeys.me }), 2500);
    const stop = setTimeout(() => clearInterval(id), 30_000);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [checkout, qc]);
  useEffect(() => {
    if (checkout === 'success' && ent && ent.access !== 'RESTRICTED') router.replace('/');
  }, [checkout, ent]);

  const goCheckout = useMutation({
    mutationFn: billingApi.checkout,
    onSuccess: async ({ url }) => {
      if (Platform.OS === 'web') window.location.assign(url);
      else await WebBrowser.openBrowserAsync(url);
    },
    onError: () => haptic.error(),
  });
  const portal = useMutation({
    mutationFn: () => billingApi.portal(),
    onSuccess: async ({ url }) => {
      if (Platform.OS === 'web') window.location.assign(url);
      else await WebBrowser.openBrowserAsync(url);
    },
  });

  const plan: PublicPlanDto | undefined = plans.data?.find((p) => p.code === selected);
  const price = plan?.prices.find((p) => p.interval === interval);
  const trialDays = ent?.trialEligible ? (price?.trialDays ?? 0) : 0;
  const now = useMemo(() => new Date(), []);
  const trialEnd = new Date(now.getTime() + trialDays * DAY);

  // ---------------------------------------------------------------- active access
  if (ent && ent.access !== 'RESTRICTED') {
    const sub = ent.subscription;
    return (
      <Screen title={t('profile.subscription')}>
        {ent.pausedHouseholds?.length ? <PausedFamilyCard paused={ent.pausedHouseholds} /> : null}
        <Card>
          <View style={{ gap: space.sm }}>
            <AppText variant="overline" tone="secondary">
              {t('billing.currentTitle')}
            </AppText>
            <AppText variant="title3">{ent.tier === 'FAMILY' ? plans.data?.find((p) => p.tier === 'FAMILY')?.name : plans.data?.find((p) => p.tier === 'PERSONAL')?.name}</AppText>
            {ent.source === 'COMPLIMENTARY' ? (
              <AppText variant="subhead" tone="secondary">
                {t('billing.complimentary')} · {ent.accessEndsAt ? t('billing.until', { date: fmtDate(new Date(ent.accessEndsAt), tz) }) : t('billing.permanent')}
              </AppText>
            ) : null}
            {ent.source === 'HOUSEHOLD_MEMBER' ? <AppText variant="subhead" tone="secondary">{t('billing.memberAccess')}</AppText> : null}
            {ent.source === 'SUPER_ADMIN' ? <AppText variant="subhead" tone="secondary">{t('billing.ownerAccess')}</AppText> : null}
            {sub ? (
              <>
                <AppText variant="subhead">
                  {t(`billing.status.${sub.status as 'ACTIVE'}`)}
                  {sub.amountCents != null ? ` · ${formatCurrency(sub.amountCents, sub.currency)}${sub.interval === 'YEAR' ? t('billing.perYear') : t('billing.perMonth')}` : ''}
                </AppText>
                <AppText variant="footnote" tone="secondary">
                  {sub.status === 'TRIALING' && sub.trialEnd
                    ? t('billing.trialEndsOn', { date: fmtDate(new Date(sub.trialEnd), tz) })
                    : sub.currentPeriodEnd
                      ? sub.cancelAtPeriodEnd
                        ? t('billing.endsOn', { date: fmtDate(new Date(sub.currentPeriodEnd), tz) })
                        : t('billing.renewsOn', { date: fmtDate(new Date(sub.currentPeriodEnd), tz) })
                      : ''}
                </AppText>
              </>
            ) : null}
          </View>
        </Card>
        {ent.access === 'GRACE' && ent.accessEndsAt ? <InlineAlert tone="warning" message={t('billing.graceBody', { date: fmtDate(new Date(ent.accessEndsAt), tz) })} /> : null}
        {ent.source === 'SUBSCRIPTION' ? (
          <View style={{ gap: space.sm }}>
            <Button title={t('billing.manage')} icon="card" onPress={() => portal.mutate()} loading={portal.isPending} />
            <AppText variant="footnote" tone="secondary" center>
              {t('billing.manageHint')}
            </AppText>
          </View>
        ) : null}
        {portal.error ? <InlineAlert message={errorMessage(t, portal.error)} /> : null}
        {/* Owners of a Family household get the guided switch (who is affected, what is kept) before Stripe. */}
        {ent.tier === 'FAMILY' && (ent.source === 'SUBSCRIPTION' || ent.source === 'COMPLIMENTARY') && activeHousehold?.role === 'OWNER' ? (
          <Button title={t('downgrade.open')} variant="secondary" onPress={() => router.push('/downgrade' as never)} />
        ) : null}
        <Button title={t('common.done')} variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  // ---------------------------------------------------------------- choose a plan
  const paymentsOff = status.data?.payments === 'disabled';
  const restrictedAfterSub = ent?.source === 'SUBSCRIPTION';

  return (
    <Screen title={restrictedAfterSub ? t('billing.restrictedTitle') : t('billing.title')} subtitle={restrictedAfterSub ? t('billing.restrictedBody') : t('billing.subtitle')}>
      {ent?.pausedHouseholds?.length ? <PausedFamilyCard paused={ent.pausedHouseholds} /> : null}
      {checkout === 'success' ? <InlineAlert tone="info" message={t('billing.checkoutReturned')} /> : null}
      {status.data?.payments === 'test' ? <InlineAlert tone="info" message={t('billing.testMode')} /> : null}

      {paymentsOff ? (
        <Card>
          <EmptyState icon="card" title={t('billing.unavailableTitle')} body={t('billing.unavailableBody')} />
        </Card>
      ) : (
        <>
          <Segmented<BillingIntervalDto>
            accessibilityLabel={t('billing.title')}
            value={interval}
            onChange={setBillingInterval}
            options={[
              { value: 'MONTH', label: t('billing.monthly') },
              { value: 'YEAR', label: t('billing.yearly') },
            ]}
          />
          {plans.isLoading ? <Skeleton height={140} radius={radius.lg} /> : null}
          {plans.data?.map((p) => {
            const pr = p.prices.find((x) => x.interval === interval);
            const monthly = p.prices.find((x) => x.interval === 'MONTH');
            const yearly = p.prices.find((x) => x.interval === 'YEAR');
            // Savings computed from the actual prices, never hardcoded.
            const savePct = monthly && yearly ? Math.round((1 - yearly.amountCents / (monthly.amountCents * 12)) * 100) : 0;
            const active = selected === p.code;
            if (!pr) return null;
            return (
              <Pressable
                key={p.code}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  haptic.select();
                  setSelected(p.code);
                }}
              >
                <Card style={{ borderWidth: 2, borderColor: active ? colors.accent : 'transparent' }}>
                  <View style={{ gap: space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <AppText variant="headline" style={{ flex: 1 }}>
                        {p.name}
                      </AppText>
                      {interval === 'YEAR' && savePct > 0 ? (
                        <View style={{ backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2 }}>
                          <AppText variant="caption" tone="accent">
                            {t('billing.save', { percent: savePct })}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                    <AppText variant="title2">
                      {formatCurrency(pr.amountCents, pr.currency)}
                      <AppText variant="subhead" tone="secondary">
                        {interval === 'YEAR' ? t('billing.perYear') : t('billing.perMonth')}
                      </AppText>
                    </AppText>
                    <AppText variant="footnote" tone="secondary">
                      {t('billing.accounts', { count: p.memberLimit })}
                    </AppText>
                    <AppText variant="subhead" tone="secondary">
                      {p.tier === 'FAMILY' ? t('billing.familyDesc') : t('billing.personalDesc')}
                    </AppText>
                  </View>
                </Card>
              </Pressable>
            );
          })}

          {price ? (
            <Card tone="muted">
              <View style={{ gap: space.xs }}>
                <AppText variant="subheadStrong">{t('billing.summaryTitle')}</AppText>
                {trialDays > 0 ? (
                  <>
                    <AppText variant="footnote">{t('billing.trialStart', { date: fmtDate(now, tz) })}</AppText>
                    <AppText variant="footnote">{t('billing.trialEnd', { date: fmtDate(trialEnd, tz) })}</AppText>
                    <AppText variant="footnote">{t('billing.firstCharge', { amount: formatCurrency(price.amountCents, price.currency), date: fmtDate(trialEnd, tz) })}</AppText>
                  </>
                ) : (
                  <AppText variant="footnote">{t('billing.chargeNow', { amount: formatCurrency(price.amountCents, price.currency) })}</AppText>
                )}
                <AppText variant="footnote">{interval === 'YEAR' ? t('billing.renewsYearly') : t('billing.renewsMonthly')}</AppText>
                <AppText variant="footnote">{t('billing.cancelInfo')}</AppText>
                <AppText variant="footnote" tone="secondary">
                  {t('billing.vatNote')} {t('billing.walletNote')}
                </AppText>
              </View>
            </Card>
          ) : null}

          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            onPress={() => {
              setConsent((v) => !v);
              setConsentError(false);
            }}
            style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', minHeight: 44 }}
          >
            <View style={{ width: 24, height: 24, marginTop: 2, borderRadius: 6, borderWidth: 1.5, borderColor: consent ? colors.accent : consentError ? colors.danger : colors.textTertiary, backgroundColor: consent ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {consent ? <Icon name="checkSmall" size={15} color={colors.onAccent} weight="bold" /> : null}
            </View>
            <AppText variant="footnote" style={{ flex: 1 }}>
              {t('billing.consent')}
            </AppText>
          </Pressable>
          {consentError ? <InlineAlert message={t('billing.consentRequired')} /> : null}
          <AppText variant="footnote" tone="secondary">
            {t('legal.billingNote')}{' '}
            <AppText variant="footnote" tone="accent" accessibilityRole="link" onPress={() => router.push('/legal/terms' as never)}>
              {t('legal.terms')}
            </AppText>
          </AppText>
          {goCheckout.error ? <InlineAlert message={errorMessage(t, goCheckout.error)} /> : null}
          <Button
            title={goCheckout.isPending ? t('billing.redirecting') : trialDays > 0 ? t('billing.cta') : t('billing.ctaNoTrial')}
            loading={goCheckout.isPending}
            disabled={!price || !price.purchasable}
            onPress={() => {
              if (!consent) return setConsentError(true);
              if (price) goCheckout.mutate(price.id);
            }}
          />
          {price && !price.purchasable ? <AppText variant="footnote" tone="secondary" center>{t('errors.PRICE_NOT_CONFIGURED')}</AppText> : null}
        </>
      )}

      <Card>
        <View style={{ gap: space.md }}>
          <AppText variant="headline">{t('billing.invitedTitle')}</AppText>
          <AppText variant="subhead" tone="secondary">
            {t('billing.invitedBody')}
          </AppText>
          <JoinHouseholdForm />
        </View>
      </Card>
      <Button title={t('billing.signOut')} variant="ghost" onPress={() => void signOut().then(() => qc.clear())} />
    </Screen>
  );
}
