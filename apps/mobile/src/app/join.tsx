import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { JoinHouseholdForm } from '@/components/JoinHouseholdForm';
import { Screen } from '@/components/ui';
import { useMe } from '@/lib/queries';
import { useSession } from '@/state/session';

/** Deep link target for invitations: freshhome://join?code=ABCD-EF23 */
export default function Join() {
  const { t } = useTranslation();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const status = useSession((s) => s.status);
  const me = useMe();

  if (status !== 'signedIn') return <Redirect href="/" />;
  if (!me.data?.households.length) return <Redirect href={{ pathname: '/onboarding', params: code ? { code } : {} }} />;

  return (
    <Screen title={t('onboarding.join.title')} subtitle={t('onboarding.join.body')} keyboard>
      <JoinHouseholdForm initialCode={code} onJoined={() => router.replace('/')} />
    </Screen>
  );
}
