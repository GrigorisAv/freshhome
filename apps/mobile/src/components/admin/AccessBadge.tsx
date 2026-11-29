import type { EntitlementDto } from '@freshhome/shared';
import { useTranslation } from 'react-i18next';
import { Badge } from './AdminKit';

/** "Source · Tier" with a tone for the access state (full / grace / restricted). */
export function AccessBadge({ e }: { e: EntitlementDto }) {
  const { t } = useTranslation();
  const tone = e.access === 'FULL' ? 'accent' : e.access === 'GRACE' ? 'warning' : 'neutral';
  const label = `${t(`admin.source.${e.source}`)}${e.tier ? ` · ${t(`admin.tier.${e.tier}`)}` : ''}`;
  return <Badge label={label} tone={tone} />;
}
