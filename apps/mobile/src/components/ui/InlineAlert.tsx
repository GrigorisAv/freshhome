import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';

export function InlineAlert({ message, tone = 'danger' }: { message: string; tone?: 'danger' | 'info' | 'warning' }) {
  const { colors, radius, space } = useTheme();
  const c = {
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    info: { bg: colors.infoSoft, fg: colors.info },
    warning: { bg: colors.warningSoft, fg: colors.warning },
  }[tone];
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', backgroundColor: c.bg, borderRadius: radius.md, padding: space.md }}
    >
      <Icon name="alert" size={18} color={c.fg} />
      <AppText variant="subhead" style={{ color: c.fg, flex: 1 }}>
        {message}
      </AppText>
    </View>
  );
}
