/**
 * Calendar-date helpers. Expiration dates are calendar dates (no time, no zone),
 * represented everywhere as ISO strings `YYYY-MM-DD`. "Today" depends on the
 * household's timezone, so it is always computed explicitly.
 */

export type IsoDate = string;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toIsoDate(year: number, month: number, day: number): IsoDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseIsoDate(value: IsoDate): { year: number; month: number; day: number } {
  const m = ISO_RE.exec(value);
  if (!m) throw new Error(`Invalid ISO date: ${value}`);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!isValidCalendarDate(year, month, day)) throw new Error(`Invalid calendar date: ${value}`);
  return { year, month, day };
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const m = ISO_RE.exec(value);
  return !!m && isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** The calendar date "now" in the given IANA timezone. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function toUtcMs(date: IsoDate): number {
  const { year, month, day } = parseIsoDate(date);
  return Date.UTC(year, month - 1, day);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86_400_000);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(toUtcMs(date) + days * 86_400_000);
  return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Greek/European display format DD/MM/YYYY. */
export function formatDisplayDate(date: IsoDate): string {
  const { year, month, day } = parseIsoDate(date);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Day of week for a calendar date: 0 = Monday … 6 = Sunday (European week). */
export function isoWeekday(date: IsoDate): number {
  const { year, month, day } = parseIsoDate(date);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/**
 * Calendar range of a budget period containing `today`, shifted by `offset` periods
 * (0 = current, -1 = previous). Weeks start on Monday; months are calendar months.
 */
export function periodRange(today: IsoDate, period: 'WEEK' | 'MONTH', offset = 0): { start: IsoDate; end: IsoDate } {
  if (period === 'WEEK') {
    const start = addDays(addDays(today, -isoWeekday(today)), offset * 7);
    return { start, end: addDays(start, 6) };
  }
  const { year, month } = parseIsoDate(today);
  const idx = year * 12 + (month - 1) + offset;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return { start: toIsoDate(y, m, 1), end: toIsoDate(y, m, daysInMonth(y, m)) };
}

/** "HH:MM" → minutes after midnight. */
export function minutesOfDay(hhmm: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) throw new Error(`Invalid time: ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Local wall-clock minutes after midnight in a timezone. */
export function localMinutes(timeZone: string, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

/** True when `minutes` falls in [start, end), handling ranges that wrap past midnight (22:00–08:00). */
export function isWithinQuietHours(minutes: number, start: string | null | undefined, end: string | null | undefined): boolean {
  if (!start || !end) return false;
  const s = minutesOfDay(start);
  const e = minutesOfDay(end);
  if (s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}
