import { formatDisplayDate, type IsoDate } from '@freshhome/shared';
import { intlLocale } from '@/i18n';

/** DD/MM/YYYY regardless of language (European format is a product requirement). */
export const formatDate = (iso: IsoDate) => formatDisplayDate(iso);

export function formatDateTime(isoInstant: string, timeZone: string): string {
  const d = new Date(isoInstant);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat(intlLocale(), { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date} ${time}`;
}

export function formatCurrency(cents: number, currency = 'EUR'): string {
  return new Intl.NumberFormat(intlLocale(), { style: 'currency', currency }).format(cents / 100);
}

export function formatNumber(n: number, maxFractionDigits = 2): string {
  return new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: maxFractionDigits }).format(n);
}

/** Hour in the household timezone, for greetings. */
export function hourIn(timeZone: string, now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24;
}
