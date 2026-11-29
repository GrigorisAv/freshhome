import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

/** Calm, centered empty/unavailable state: one icon, one sentence of title, one of explanation. */
export function EmptyState({
  icon,
  title,
  body,
  badge,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  badge?: string;
  action?: ReactNode;
}) {
  const { colors, space, radius } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: space.xl, paddingVertical: space.xxl, gap: space.md }} accessible accessibilityLabel={`${title}. ${body}`}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}>
        <Icon name={icon} size={32} color={colors.accentStrong} />
      </View>
      {badge ? (
        <View style={{ backgroundColor: colors.surfaceMuted, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs }}>
          <AppText variant="caption" tone="secondary">
            {badge}
          </AppText>
        </View>
      ) : null}
      <AppText variant="title3" center>
        {title}
      </AppText>
      <AppText variant="subhead" tone="secondary" center style={{ maxWidth: 340 }}>
        {body}
      </AppText>
      {action ? <View style={{ marginTop: space.sm, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}
