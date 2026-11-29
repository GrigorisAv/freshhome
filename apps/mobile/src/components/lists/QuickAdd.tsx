import { type AddItemInput, normalizeText } from '@freshhome/shared';
import { forwardRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, TextInput, type TextInputInstance, View } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useSuggestions } from '@/lib/lists';
import { useTheme } from '@/theme/theme';

/**
 * Add bar: type and press enter (one action), or tap a suggestion from this
 * household's own history. The keyboard stays open for adding several items in a row.
 */
export const QuickAdd = forwardRef<TextInputInstance, { householdId: string; onAdd: (input: AddItemInput) => void; autoFocus?: boolean; exclude?: string[] }>(function QuickAdd(
  { householdId, onAdd, autoFocus, exclude = [] },
  ref,
) {
  const { t } = useTranslation();
  const { colors, space, radius, typography } = useTheme();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const q = text.trim();
  const suggestions = useSuggestions(householdId, q);

  const submit = (name = q, extra: Partial<AddItemInput> = {}) => {
    if (!name) return;
    haptic.tap();
    onAdd({ name, ...extra });
    setText('');
  };

  // Never suggest something that is already waiting on the list.
  const skip = new Set([q, ...exclude].map((n) => normalizeText(n)));
  const chips = (suggestions.data ?? []).filter((s) => !skip.has(normalizeText(s.name))).slice(0, 8);

  return (
    <View style={{ gap: space.sm }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          borderWidth: 1.5,
          borderColor: focused ? colors.accent : colors.hairline,
          paddingLeft: space.md,
          minHeight: 52,
        }}
      >
        <Icon name="add" size={20} color={colors.brand} weight="semibold" />
        <TextInput
          ref={ref}
          value={text}
          onChangeText={setText}
          placeholder={t('lists.addPlaceholder')}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={t('lists.addPlaceholder')}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={() => submit()}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          autoCorrect
          maxLength={120}
          selectionColor={colors.accent}
          style={[typography.body, { flex: 1, color: colors.text, paddingHorizontal: space.sm, paddingVertical: space.md }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
        {q ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('lists.add')}
            onPress={() => submit()}
            style={({ pressed }) => ({ backgroundColor: pressed ? colors.accentStrong : colors.accent, borderRadius: radius.sm, paddingHorizontal: space.md, minHeight: 40, justifyContent: 'center', marginRight: 6 })}
          >
            <AppText variant="subheadStrong" style={{ color: colors.onAccent }}>
              {t('lists.add')}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {chips.length ? (
        <View style={{ gap: space.xs }}>
          <AppText variant="caption" tone="secondary">
            {q ? t('lists.suggestions') : t('lists.frequent')}
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: space.sm }}>
            {chips.map((s) => (
              <Pressable
                key={s.name}
                accessibilityRole="button"
                accessibilityLabel={`${t('lists.add')}: ${s.name}`}
                onPress={() => submit(s.name, { unit: s.unit, categoryCode: s.categoryCode, source: q ? 'HISTORY' : 'FREQUENT' })}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  minHeight: 36,
                  paddingHorizontal: space.md,
                  borderRadius: radius.pill,
                  backgroundColor: pressed ? colors.surfacePressed : colors.surface,
                  borderWidth: 1,
                  borderColor: colors.hairline,
                })}
              >
                <Icon name="add" size={14} color={colors.accentStrong} />
                <AppText variant="subhead">{s.name}</AppText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
});
