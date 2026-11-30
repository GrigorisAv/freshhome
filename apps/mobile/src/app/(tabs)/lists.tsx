import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { createListSchema } from '@freshhome/shared';
import { Badge, Chip } from '@/components/admin/AdminKit';
import { QuickAddFab } from '@/components/lists/QuickAddFab';
import { AppText, Button, Card, Icon, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { validate } from '@/lib/forms';
import { listKeys, listsApi, useLists } from '@/lib/lists';
import { useActiveHousehold } from '@/lib/queries';
import { useTheme } from '@/theme/theme';

export default function ListsTab() {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const qc = useQueryClient();
  const { household } = useActiveHousehold();
  const lists = useLists(household?.id);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string>();
  const readOnly = household?.role === 'READ_ONLY';

  const refresh = () => void qc.invalidateQueries({ queryKey: listKeys.all(household?.id ?? '') });
  const create = useMutation({
    mutationFn: (n: string) => listsApi.create(household!.id, n),
    onSuccess: (l) => {
      setCreating(false);
      setName('');
      refresh();
      router.push(`/list/${l.id}?add=1` as never);
    },
  });
  const duplicate = useMutation({ mutationFn: (v: { id: string; name: string }) => listsApi.duplicate(v.id, v.name), onSuccess: refresh });

  const submit = () => {
    const v = validate(t, createListSchema, { name });
    if (!v.ok) return setErr(v.errors['name']);
    setErr(undefined);
    create.mutate(v.data.name);
  };

  const defaultList = lists.data?.find((l) => l.isDefault);

  return (
    <View style={{ flex: 1 }}>
      <Screen
        wide
        title={t('lists.title')}
        tabBarInset
        fabInset={!readOnly}
        refreshing={lists.isRefetching}
        onRefresh={() => void lists.refetch()}
        headerRight={!readOnly ? <Button title={t('lists.newList')} icon="add" size="md" variant="secondary" fullWidth={false} onPress={() => setCreating((v) => !v)} /> : undefined}
        keyboard
      >
        {creating ? (
          <Card>
            <View style={{ gap: space.md }}>
              <TextField label={t('lists.newListName')} placeholder={t('lists.newListPlaceholder')} value={name} onChangeText={setName} error={err} autoFocus onSubmitEditing={submit} returnKeyType="done" />
              {create.error ? <InlineAlert message={errorMessage(t, create.error)} /> : null}
              <Button title={t('lists.create')} onPress={submit} loading={create.isPending} />
            </View>
          </Card>
        ) : null}
        {lists.error ? <InlineAlert message={errorMessage(t, lists.error)} /> : null}
        {lists.isLoading ? <Skeleton height={120} /> : null}
        {duplicate.error ? <InlineAlert message={errorMessage(t, duplicate.error)} /> : null}

        {lists.data?.map((l) => {
          const total = l.pending + l.purchased;
          const ratio = total ? l.purchased / total : 0;
          return (
            <Pressable key={l.id} accessibilityRole="button" accessibilityLabel={`${l.name}, ${t('lists.progress', { done: l.purchased, total })}`} onPress={() => router.push(`/list/${l.id}` as never)}>
              {({ pressed }) => (
                <Card style={{ opacity: pressed ? 0.85 : 1 }}>
                  <View style={{ gap: space.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <Icon name="cart" size={20} color={colors.brand} />
                      <AppText variant="headline" style={{ flex: 1 }} numberOfLines={1}>
                        {l.name}
                      </AppText>
                      {l.isDefault ? <Badge label={t('lists.defaultBadge')} tone="accent" /> : null}
                      <Icon name="chevronRight" size={14} color={colors.textTertiary} />
                    </View>
                    <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: colors.accentSoft, overflow: 'hidden' }}>
                      <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: colors.accent }} />
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                      <AppText variant="footnote" tone="secondary">
                        {total ? t('lists.progress', { done: l.purchased, total }) : t('lists.empty')}
                      </AppText>
                      {l.estimatedTotalCents ? (
                        <AppText variant="footnote" tone="secondary">
                          {t('lists.estimatedTotal')} ≈ {formatCurrency(l.estimatedTotalCents, 'EUR')}
                        </AppText>
                      ) : null}
                    </View>
                    {!readOnly && total > 0 ? (
                      <View style={{ flexDirection: 'row' }}>
                        <Chip label={t('lists.duplicate')} selected={false} onPress={() => duplicate.mutate({ id: l.id, name: t('lists.duplicateName', { name: l.name }).slice(0, 60) })} />
                      </View>
                    ) : null}
                  </View>
                </Card>
              )}
            </Pressable>
          );
        })}
      </Screen>
      {!readOnly ? <QuickAddFab listId={defaultList?.id} /> : null}
    </View>
  );
}
