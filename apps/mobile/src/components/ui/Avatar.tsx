import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';

const TINTS = ['accent', 'info', 'warning'] as const;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toLocaleUpperCase('el-GR') || '·';
}

export function Avatar({ name, size = 36, index = 0 }: { name: string; size?: number; index?: number }) {
  const { colors } = useTheme();
  const tone = TINTS[index % TINTS.length]!;
  const bg = { accent: colors.accentSoft, info: colors.infoSoft, warning: colors.warningSoft }[tone];
  const fg = { accent: colors.accentStrong, info: colors.info, warning: colors.warning }[tone];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface }}
    >
      <AppText variant="subheadStrong" style={{ color: fg, fontSize: size * 0.38 }} maxFontSizeMultiplier={1}>
        {initials(name)}
      </AppText>
    </View>
  );
}
