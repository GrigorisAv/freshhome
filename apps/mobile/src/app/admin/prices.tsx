import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { fmtDate, Section, StatTile, TileGrid } from '@/components/admin/AdminKit';
import { AppText, Button, Card, InlineAlert, Screen, Skeleton, TextField } from '@/components/ui';
import { adminApi } from '@/lib/adminApi';
import { errorMessage } from '@/lib/errors';

/** Asks the browser for a CSV file and reads it as text (web only; the PWA is the product). */
function pickCsv(): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv,text/plain';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then((text) => resolve({ name: file.name, text }), () => resolve(null));
    };
    input.click();
  });
}

/** Admin: load supermarket price data (CSV) for the list price comparison. */
export default function AdminPrices() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['admin', 'prices'], queryFn: adminApi.priceStatus });
  const [attribution, setAttribution] = useState('Data for Greece (PosoKanei)');
  const [source, setSource] = useState('dataforgreece');
  const upload = useMutation({
    mutationFn: async () => {
      const file = await pickCsv();
      if (!file) return null;
      return adminApi.importPrices(file.text, { source, attribution, fileName: file.name });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin', 'prices'] }),
  });
  const s = status.data;
  const r = upload.data;

  return (
    <Screen title={t('admin.prices.title')} subtitle={t('admin.prices.subtitle')} wide>
      <Section title={t('admin.prices.loaded')}>
        {s ? (
          <TileGrid>
            <StatTile label={t('admin.prices.chains')} value={String(s.chains)} />
            <StatTile label={t('admin.prices.products')} value={String(s.products)} />
            <StatTile label={t('admin.prices.quotes')} value={String(s.quotes)} />
            <StatTile label={t('admin.prices.asOf')} value={s.pricesAsOf ? fmtDate(s.pricesAsOf) : '—'} />
          </TileGrid>
        ) : (
          <Skeleton height={96} />
        )}
      </Section>

      <Section title={t('admin.prices.uploadTitle')}>
        <Card>
          <View style={{ gap: 12 }}>
            <AppText variant="subhead" tone="secondary">
              {t('admin.prices.uploadBody')}
            </AppText>
            <TextField label={t('admin.prices.attribution')} value={attribution} onChangeText={setAttribution} />
            <TextField label={t('admin.prices.source')} value={source} onChangeText={(v) => setSource(v.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} autoCapitalize="none" />
            {Platform.OS === 'web' ? (
              <Button title={upload.isPending ? t('admin.prices.uploading') : t('admin.prices.choose')} icon="download" loading={upload.isPending} onPress={() => upload.mutate()} />
            ) : (
              <InlineAlert tone="info" message={t('admin.prices.webOnly')} />
            )}
            {upload.error ? <InlineAlert tone="danger" message={errorMessage(t, upload.error)} /> : null}
            {r ? (
              <View style={{ gap: 6 }}>
                <InlineAlert tone="info" message={t('admin.prices.result', { rows: r.rows, products: r.products, chains: r.chains, quotes: r.quotes, skipped: r.skipped })} />
                <AppText variant="footnote" tone="secondary">
                  {t('admin.prices.columns', { columns: Object.entries(r.columns).map(([k, v]) => `${k} ← ${v}`).join(', ') })}
                </AppText>
                {r.problems.length ? (
                  <AppText variant="footnote" tone="secondary">
                    {t('admin.prices.problems')}: {r.problems.join(' · ')}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
        </Card>
      </Section>

      <Section title={t('admin.prices.history')}>
        <Card>
          {s && s.imports.length ? (
            <View style={{ gap: 10 }}>
              {s.imports.map((i) => (
                <View key={i.id} style={{ gap: 2 }}>
                  <AppText variant="subhead">
                    {fmtDate(i.createdAt)} · {i.fileName ?? i.source}
                  </AppText>
                  <AppText variant="footnote" tone="secondary">
                    {i.attribution} · {t('admin.prices.historyLine', { rows: i.rows, products: i.products, quotes: i.quotes, skipped: i.skipped })}
                  </AppText>
                </View>
              ))}
            </View>
          ) : (
            <AppText variant="subhead" tone="secondary">
              {t('admin.prices.none')}
            </AppText>
          )}
        </Card>
      </Section>
    </Screen>
  );
}
