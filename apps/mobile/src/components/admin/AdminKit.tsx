import { type PropsWithChildren, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { AppText, Card, Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/theme/theme';

/** Stat tile: label (sentence case) · value (semibold, compact) · optional hint. No invented deltas. */
export function StatTile({ label, value, hint, tone = 'default' }: { label: string; value: string; hint?: string; tone?: 'default' | 'warning' | 'danger' }) {
  const { colors, space } = useTheme();
  return (
    <Card style={{ flexGrow: 1, flexBasis: 180, minWidth: 160 }}>
      <View style={{ gap: space.xs }} accessible accessibilityLabel={`${label}: ${value}`}>
        <AppText variant="footnote" tone="secondary">
          {label}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {tone !== 'default' ? <Icon name="alert" size={16} color={tone === 'danger' ? colors.danger : colors.warning} /> : null}
          <AppText variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
            {value}
          </AppText>
        </View>
        {hint ? (
          <AppText variant="caption" tone="tertiary">
            {hint}
          </AppText>
        ) : null}
      </View>
    </Card>
  );
}

export function TileGrid({ children }: PropsWithChildren) {
  const { space } = useTheme();
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
}

export function Section({ title, note, right, children }: PropsWithChildren<{ title: string; note?: string; right?: ReactNode }>) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <AppText variant="headline" accessibilityRole="header">
          {title}
        </AppText>
        {right}
      </View>
      {note ? (
        <AppText variant="footnote" tone="secondary">
          {note}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

export type BadgeTone = 'neutral' | 'accent' | 'warning' | 'danger' | 'info';

/** Status/label pill. Status colours always come with text, never colour alone. */
export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: BadgeTone; icon?: IconName }) {
  const { colors, radius, space } = useTheme();
  const c = {
    neutral: { bg: colors.surfaceMuted, fg: colors.textSecondary },
    accent: { bg: colors.accentSoft, fg: colors.accentStrong },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    info: { bg: colors.infoSoft, fg: colors.info },
  }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.bg, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, alignSelf: 'flex-start' }}>
      {icon ? <Icon name={icon} size={12} color={c.fg} /> : null}
      <AppText variant="caption" style={{ color: c.fg }} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: 36,
        justifyContent: 'center',
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        backgroundColor: selected ? colors.accent : colors.surface,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.hairline,
      }}
    >
      <AppText variant="subhead" style={{ color: selected ? colors.onAccent : colors.text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function Pager({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
      <Chip label={t('admin.users.prev')} selected={false} onPress={() => page > 1 && onChange(page - 1)} />
      <AppText variant="footnote" tone="secondary">
        {t('admin.users.page', { page, pages, total })}
      </AppText>
      <Chip label={t('admin.users.next')} selected={false} onPress={() => page < pages && onChange(page + 1)} />
    </View>
  );
}

export const useWide = () => useWindowDimensions().width >= 900;

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  display: string;
}

/**
 * Single-series column chart (no legend needed: the title names the series).
 * Marks: ≤24px wide, 4px rounded top, square on the baseline, 2px surface gap,
 * recessive baseline, selective label (latest value only), hover/press tooltip,
 * and a table view for screen readers and exact values.
 */
export function BarChart({ data, height = 180, tableHeaders }: { data: BarDatum[]; height?: number; tableHeaders: [string, string] }) {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const [active, setActive] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  const latest = data.at(-1);
  const focus = data.find((d) => d.key === active) ?? null;

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end' }}>
        <Chip label={t('admin.finance.showChart')} selected={!table} onPress={() => setTable(false)} />
        <Chip label={t('admin.finance.showTable')} selected={table} onPress={() => setTable(true)} />
      </View>
      {table ? (
        <View accessibilityRole="list">
          <View style={{ flexDirection: 'row', paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            <AppText variant="footnote" tone="secondary" style={{ flex: 1 }}>
              {tableHeaders[0]}
            </AppText>
            <AppText variant="footnote" tone="secondary">
              {tableHeaders[1]}
            </AppText>
          </View>
          {data.map((d) => (
            <View key={d.key} style={{ flexDirection: 'row', paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
              <AppText variant="subhead" style={{ flex: 1 }}>
                {d.label}
              </AppText>
              <AppText variant="subhead" style={{ fontVariant: ['tabular-nums'] }}>
                {d.display}
              </AppText>
            </View>
          ))}
        </View>
      ) : (
        <View>
          <View style={{ height: 20, justifyContent: 'center' }}>
            <AppText variant="footnote" tone="secondary" accessibilityLiveRegion="polite">
              {focus ? `${focus.label}: ${focus.display}` : latest ? `${latest.label}: ${latest.display}` : ''}
            </AppText>
          </View>
          <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            {data.map((d) => {
              const h = d.value <= 0 ? 0 : Math.max(2, (d.value / max) * (height - 8));
              const isActive = active === d.key;
              return (
                <Pressable
                  key={d.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.label}: ${d.display}`}
                  onPress={() => setActive(isActive ? null : d.key)}
                  {...(Platform.OS === 'web' ? { onHoverIn: () => setActive(d.key), onHoverOut: () => setActive(null) } : {})}
                  // Hit target is the full column slot, larger than the mark.
                  style={{ flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end' }}
                >
                  <View
                    style={{
                      width: '70%',
                      maxWidth: 24,
                      height: h,
                      backgroundColor: isActive ? colors.accentStrong : colors.accent,
                      borderTopLeftRadius: Math.min(4, radius.sm),
                      borderTopRightRadius: Math.min(4, radius.sm),
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 2, marginTop: 4 }}>
            {data.map((d, i) => (
              <AppText key={d.key} variant="caption" tone="tertiary" style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>
                {/* Every other label on long series to avoid collisions. */}
                {data.length > 8 && i % 2 === 1 ? '' : d.label.slice(0, 5)}
              </AppText>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

/** Compact two-column key/value line. */
export function KV({ k, v }: { k: string; v: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 4 }}>
      <AppText variant="subhead" tone="secondary">
        {k}
      </AppText>
      {typeof v === 'string' ? <AppText variant="subhead" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</AppText> : v}
    </View>
  );
}

/** DD/MM/YYYY → ISO instant at the end of that day (Athens), or null if invalid/past. */
export function parseGreekDate(input: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T23:59:59+02:00`);
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== new Date(Date.UTC(y, mo - 1, d)).getUTCDate() || date.getTime() < Date.now()) return null;
  return date.toISOString();
}

export const fmtDate = (iso: string | null | undefined, tz = 'Europe/Athens') =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso)) : '—';
