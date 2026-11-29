import { View } from 'react-native';
import { AppText } from '@/components/ui';
import { NUTRI_COLORS } from '@/lib/nutrition';

/** Nutri-Score letter in its official colour; the text always states the grade (colour is not the only signal). */
export function NutriScore({ grade, size = 'md' }: { grade: string | null; size?: 'sm' | 'md' }) {
  if (!grade || !NUTRI_COLORS[grade]) return null;
  const c = NUTRI_COLORS[grade]!;
  const sm = size === 'sm';
  return (
    <View accessible accessibilityLabel={`Nutri-Score ${grade.toUpperCase()}`} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.bg, borderRadius: 6, paddingHorizontal: sm ? 6 : 10, paddingVertical: sm ? 2 : 4, gap: 4 }}>
      {!sm ? (
        <AppText variant="caption" style={{ color: c.fg, fontFamily: 'Inter_600SemiBold' }}>
          Nutri-Score
        </AppText>
      ) : null}
      <AppText variant={sm ? 'caption' : 'subheadStrong'} style={{ color: c.fg, fontFamily: 'Inter_700Bold' }}>
        {grade.toUpperCase()}
      </AppText>
    </View>
  );
}
