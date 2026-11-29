import { Pressable, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;
}) {
  const { colors, radius, space, touch, elevation } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={{ flexDirection: 'row', backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: 3, gap: 3 }}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
            onPress={() => {
              if (!selected) {
                haptic.select();
                onChange(o.value);
              }
            }}
            style={[
              {
                flex: 1,
                minHeight: touch.min - 6,
                borderRadius: radius.md - 3,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: space.sm,
                backgroundColor: selected ? colors.surface : 'transparent',
              },
              selected ? elevation(1) : null,
            ]}
          >
            <AppText variant={selected ? 'subheadStrong' : 'subhead'} tone={selected ? 'primary' : 'secondary'} numberOfLines={1}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
