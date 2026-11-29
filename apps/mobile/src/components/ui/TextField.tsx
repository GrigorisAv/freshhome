import { forwardRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, TextInput, type TextInputInstance, type TextInputProps, View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';

export interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  secure?: boolean;
}

export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, error, hint, secure, style, onFocus, onBlur, ...rest },
  ref,
) {
  const { colors, radius, space, typography, touch } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { t } = useTranslation();
  const borderColor = error ? colors.danger : focused ? colors.accent : 'transparent';

  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="footnote" tone="secondary" style={{ marginLeft: space.xs }}>
        {label}
      </AppText>
      <View
        style={[
          styles.box,
          { backgroundColor: colors.surfaceMuted, borderRadius: radius.md, borderColor, minHeight: touch.comfortable },
        ]}
      >
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.accent}
          secureTextEntry={secure && !revealed}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          maxFontSizeMultiplier={1.6}
          style={[
            typography.body,
            { color: colors.text, flex: 1, paddingHorizontal: space.lg, paddingVertical: space.md },
            // The container draws the focus ring; suppress the browser's own outline in the web preview.
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
            style,
          ]}
          {...rest}
        />
        {secure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? t('common.hidePassword') : t('common.showPassword')}
            onPress={() => setRevealed((v) => !v)}
            hitSlop={8}
            style={{ paddingHorizontal: space.md, minHeight: touch.min, justifyContent: 'center' }}
          >
            <Icon name={revealed ? 'eyeOff' : 'eye'} size={20} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="footnote" tone="danger" style={{ marginLeft: space.xs }} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="footnote" tone="tertiary" style={{ marginLeft: space.xs }}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5 },
});
