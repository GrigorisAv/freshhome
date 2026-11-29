/**
 * Expiration-date extraction from OCR text.
 *
 * Design principles (see docs/ARCHITECTURE.md §OCR):
 *  - Never invent a date: every candidate comes from characters actually read.
 *  - Never decide silently: the result always requires user confirmation, and
 *    ambiguity is reported explicitly so the UI can ask the right question.
 *  - Distinguish use-by / best-before / unspecified expiry / manufacturing / lot.
 *  - European day-first order is assumed (DD/MM), and the assumption is recorded.
 */
import { daysBetween, daysInMonth, isValidCalendarDate, parseIsoDate, toIsoDate, type IsoDate } from './dates.js';
import type { ExpirationDateType } from './domain.js';
import { normalizeText } from './text.js';

export type DateLabelKind = 'USE_BY' | 'BEST_BEFORE' | 'EXPIRY' | 'MANUFACTURED' | 'LOT' | 'UNLABELED';
export type DatePrecision = 'DAY' | 'MONTH';

export type CandidateReason =
  | 'LABEL_USE_BY'
  | 'LABEL_BEST_BEFORE'
  | 'LABEL_EXPIRY'
  | 'LABEL_ON_PREVIOUS_LINE'
  | 'FOUR_DIGIT_YEAR'
  | 'TWO_DIGIT_YEAR'
  | 'YEAR_INFERRED'
  | 'END_OF_MONTH'
  | 'DAY_MONTH_ORDER_ASSUMED'
  | 'MONTH_NAME'
  | 'COMPACT_DIGITS'
  | 'DAY_MONTH_OR_MONTH_YEAR'
  | 'IN_PAST'
  | 'OCR_CORRECTED'
  | 'LOW_OCR_CONFIDENCE';

export interface DateCandidate {
  /** ISO calendar date. For month-precision dates this is the last day of the month. */
  date: IsoDate;
  precision: DatePrecision;
  kind: DateLabelKind;
  /** Exact text fragment the date came from (after normalization). */
  raw: string;
  lineIndex: number;
  /** 0..1 heuristic confidence, combining pattern strength, labels and OCR confidence. */
  confidence: number;
  ambiguous: boolean;
  reasons: CandidateReason[];
}

export type ParseStatus = 'CONFIDENT' | 'LOW_CONFIDENCE' | 'AMBIGUOUS' | 'NONE';

export interface ExpirationParseResult {
  status: ParseStatus;
  /** Best expiry candidate, or null. Never saved without user confirmation. */
  best: DateCandidate | null;
  /** All expiry-relevant candidates (excludes manufacturing and lot dates), best first. */
  candidates: DateCandidate[];
  /** Dates recognised as manufacturing/packing or lot codes — shown so the user understands what was ignored. */
  ignored: DateCandidate[];
  suggestedDateType: ExpirationDateType;
  /** Always true: the user must review and confirm. Present so callers cannot forget. */
  requiresConfirmation: true;
}

export interface OcrLine {
  text: string;
  /** OCR engine confidence 0..1, if available. */
  confidence?: number;
}

export interface ParseOptions {
  /** Today's calendar date in the household timezone. Required — the parser has no clock. */
  today: IsoDate;
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

type LabelKind = Exclude<DateLabelKind, 'UNLABELED'>;

/** Normalized (uppercase, accent-free) label phrases, longest first within kind order. */
const LABELS: Array<[LabelKind, string[]]> = [
  [
    'BEST_BEFORE',
    [
      'ΑΝΑΛΩΣΗ ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ ΠΡΙΝ ΑΠΟ',
      'ΑΝΑΛΩΣΗ ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ ΠΡΙΝ',
      'ΑΝΑΛΩΣΗ ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ',
      'ΑΝΑΛ. ΚΑΤΑ ΠΡΟΤ.',
      'ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ ΠΡΙΝ ΑΠΟ',
      'ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ',
      'Α.Κ.Π.Π.',
      'ΑΚΠΠ',
      'BEST BEFORE END',
      'BEST BEFORE',
      'BEST BY',
      'BBE',
      'BB',
    ],
  ],
  ['USE_BY', ['ΑΝΑΛΩΣΗ ΕΩΣ', 'ΑΝΑΛΩΣΗ ΜΕΧΡΙ', 'ΚΑΤΑΝΑΛΩΣΗ ΕΩΣ', 'ΧΡΗΣΗ ΕΩΣ', 'USE BY', 'USE BEFORE']],
  [
    'MANUFACTURED',
    [
      'ΗΜΕΡΟΜΗΝΙΑ ΠΑΡΑΓΩΓΗΣ',
      'ΗΜΕΡΟΜΗΝΙΑ ΣΥΣΚΕΥΑΣΙΑΣ',
      'ΗΜ. ΠΑΡΑΓΩΓΗΣ',
      'ΗΜ. ΣΥΣΚΕΥΑΣΙΑΣ',
      'ΠΑΡΑΓΩΓΗΣ',
      'ΠΑΡΑΓΩΓΗ',
      'ΣΥΣΚΕΥΑΣΙΑ',
      'ΠΑΡ.',
      'PRODUCTION DATE',
      'MANUFACTURED',
      'PACKED ON',
      'PACKED',
      'PROD.',
      'PROD',
      'MFG',
      'MFD',
      'PKD',
    ],
  ],
  [
    'EXPIRY',
    [
      'ΗΜΕΡΟΜΗΝΙΑ ΛΗΞΗΣ',
      'ΗΜ/ΝΙΑ ΛΗΞΗΣ',
      'ΗΜ. ΛΗΞΗΣ',
      'ΛΗΞΗΣ',
      'ΛΗΞΗ',
      'EXPIRY DATE',
      'EXPIRATION DATE',
      'EXPIRY',
      'EXPIRES',
      'EXP.',
      'EXP',
      'ΑΝΑΛΩΣΗ',
    ],
  ],
  ['LOT', ['ΠΑΡΤΙΔΑ', 'LOT NO', 'LOT', 'BATCH']],
];

const LETTER = 'A-ZΑ-Ω';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

const LABEL_MATCHERS: Array<{ kind: LabelKind; re: RegExp }> = LABELS.flatMap(([kind, phrases]) =>
  phrases.map((phrase) => {
    const body = phrase
      .split(' ')
      .map((word) => escapeRegex(word).replace(/\\\./g, '\\.?'))
      .join('\\s*');
    return { kind, re: new RegExp(`(?<![${LETTER}0-9])${body}(?![${LETTER}])`, 'g') };
  }),
);
// "L 12345" / "L:12345" lot prefix.
LABEL_MATCHERS.push({ kind: 'LOT', re: new RegExp(`(?<![${LETTER}0-9])L\\s?[:.]?\\s?(?=\\d)`, 'g') });

interface FoundLabel {
  kind: LabelKind;
  start: number;
  end: number;
}

function findLabels(line: string): FoundLabel[] {
  const found: FoundLabel[] = [];
  for (const { kind, re } of LABEL_MATCHERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      // Longer phrases were registered first; skip overlaps with already-found labels.
      if (found.some((f) => start < f.end && end > f.start)) continue;
      found.push({ kind, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

const MONTH_NAMES: Array<[number, string[]]> = [
  [1, ['JANUARY', 'ΙΑΝΟΥΑΡΙΟΥ', 'ΙΑΝΟΥΑΡΙΟΣ']],
  [2, ['FEBRUARY', 'ΦΕΒΡΟΥΑΡΙΟΥ', 'ΦΕΒΡΟΥΑΡΙΟΣ']],
  [3, ['MARCH', 'ΜΑΡΤΙΟΥ', 'ΜΑΡΤΙΟΣ']],
  [4, ['APRIL', 'ΑΠΡΙΛΙΟΥ', 'ΑΠΡΙΛΙΟΣ']],
  [5, ['MAY', 'ΜΑΙΟΥ', 'ΜΑΙΟΣ', 'ΜΑΗ']],
  [6, ['JUNE', 'ΙΟΥΝΙΟΥ', 'ΙΟΥΝΙΟΣ']],
  [7, ['JULY', 'ΙΟΥΛΙΟΥ', 'ΙΟΥΛΙΟΣ']],
  [8, ['AUGUST', 'ΑΥΓΟΥΣΤΟΥ', 'ΑΥΓΟΥΣΤΟΣ']],
  [9, ['SEPTEMBER', 'ΣΕΠΤΕΜΒΡΙΟΥ', 'ΣΕΠΤΕΜΒΡΙΟΣ']],
  [10, ['OCTOBER', 'ΟΚΤΩΒΡΙΟΥ', 'ΟΚΤΩΒΡΙΟΣ']],
  [11, ['NOVEMBER', 'ΝΟΕΜΒΡΙΟΥ', 'ΝΟΕΜΒΡΙΟΣ']],
  [12, ['DECEMBER', 'ΔΕΚΕΜΒΡΙΟΥ', 'ΔΕΚΕΜΒΡΙΟΣ']],
];

/** A word is a month if it is a ≥3-letter prefix of a full month name (JUN, ΙΟΥΝ, SEPT, ΔΕΚ…). */
export function monthFromWord(word: string): number | null {
  const w = word.replace(/\./g, '');
  if (w.length < 3) return null;
  // JU / ΙΟΥ are shared prefixes of two months; need at least 4 letters for those.
  const matches = MONTH_NAMES.filter(([, names]) => names.some((n) => n.startsWith(w)));
  return matches.length === 1 ? matches[0]![0] : null;
}

// ---------------------------------------------------------------------------
// Date patterns
// ---------------------------------------------------------------------------

interface RawMatch {
  start: number;
  end: number;
  raw: string;
  year: number;
  month: number;
  day: number;
  precision: DatePrecision;
  base: number;
  reasons: CandidateReason[];
  ambiguous: boolean;
  /** Only accept when an expiry label is attached (compact digit strings). */
  requiresExpiryLabel?: boolean;
}

const NB = '(?<![0-9])'; // not preceded by digit
const NA = '(?![0-9])'; // not followed by digit
const SEP = '\\s?[-./]\\s?';

interface PatternContext {
  todayYear: number;
  today: IsoDate;
}

function expandYear(y: string, ctx: PatternContext): { year: number; reason: CandidateReason } {
  if (y.length === 4) return { year: Number(y), reason: 'FOUR_DIGIT_YEAR' };
  return { year: 2000 + Number(y), reason: 'TWO_DIGIT_YEAR' };
}

function plausibleYear(year: number, ctx: PatternContext): boolean {
  return year >= ctx.todayYear - 3 && year <= ctx.todayYear + 10;
}

type PatternFn = (line: string, ctx: PatternContext) => RawMatch[];

const PATTERNS: PatternFn[] = [
  // 2026-06-12 / 2026.06.12
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{4})${SEP}(\\d{1,2})${SEP}(\\d{1,2})${NA}`, 'g'))].map((m) => ({
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
      raw: m[0],
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      precision: 'DAY' as const,
      base: 0.75,
      reasons: ['FOUR_DIGIT_YEAR' as const],
      ambiguous: false,
    })),
  // 12/06/2026, 12.06.26, 12-06-2026
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{4}|\\d{2})${NA}`, 'g'))].map((m) => {
      const { year, reason } = expandYear(m[3]!, ctx);
      const day = Number(m[1]);
      const month = Number(m[2]);
      const reasons: CandidateReason[] = [reason];
      if (day <= 12 && month <= 12 && day !== month) reasons.push('DAY_MONTH_ORDER_ASSUMED');
      return {
        start: m.index ?? 0,
        end: (m.index ?? 0) + m[0].length,
        raw: m[0],
        year,
        month,
        day,
        precision: 'DAY' as const,
        base: reason === 'FOUR_DIGIT_YEAR' ? 0.75 : 0.68,
        reasons,
        ambiguous: false,
      };
    }),
  // 12 JUN 2026, 12 ΙΟΥΝ 26, 12-ΙΟΥΝΙΟΥ-2026
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{1,2})[\\s./-]*([${LETTER}]{3,12})\\.?[\\s./-]*(\\d{4}|\\d{2})${NA}`, 'g'))].flatMap(
      (m) => {
        const month = monthFromWord(m[2]!);
        if (!month) return [];
        const { year, reason } = expandYear(m[3]!, ctx);
        return [
          {
            start: m.index ?? 0,
            end: (m.index ?? 0) + m[0].length,
            raw: m[0],
            year,
            month,
            day: Number(m[1]),
            precision: 'DAY' as const,
            base: 0.78,
            reasons: ['MONTH_NAME' as const, reason],
            ambiguous: false,
          },
        ];
      },
    ),
  // JUN 2026, ΙΟΥΝ 26
  (line, ctx) =>
    [...line.matchAll(new RegExp(`(?<![${LETTER}])([${LETTER}]{3,12})\\.?[\\s./-]*(\\d{4}|\\d{2})${NA}`, 'g'))].flatMap((m) => {
      const month = monthFromWord(m[1]!);
      if (!month) return [];
      const { year, reason } = expandYear(m[2]!, ctx);
      return [
        {
          start: m.index ?? 0,
          end: (m.index ?? 0) + m[0].length,
          raw: m[0],
          year,
          month,
          day: daysInMonth(year, month),
          precision: 'MONTH' as const,
          base: 0.6,
          reasons: ['MONTH_NAME' as const, reason, 'END_OF_MONTH' as const],
          ambiguous: false,
        },
      ];
    }),
  // 06/2026
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{1,2})${SEP}(\\d{4})${NA}`, 'g'))].map((m) => {
      const year = Number(m[2]);
      const month = Number(m[1]);
      return {
        start: m.index ?? 0,
        end: (m.index ?? 0) + m[0].length,
        raw: m[0],
        year,
        month,
        day: month >= 1 && month <= 12 ? daysInMonth(year, month) : 0,
        precision: 'MONTH' as const,
        base: 0.62,
        reasons: ['FOUR_DIGIT_YEAR' as const, 'END_OF_MONTH' as const],
        ambiguous: false,
      };
    }),
  // 12/06 (day/month, year missing — typical on fresh milk) or 06/26 (month/year).
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{1,2})\\s?[./-]\\s?(\\d{2})${NA}(?!\\s?[./-]\\s?\\d)`, 'g'))].flatMap((m) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const start = m.index ?? 0;
      const end = start + m[0].length;
      const out: RawMatch[] = [];
      const asMonthYear = a >= 1 && a <= 12 && plausibleYear(2000 + b, ctx) && 2000 + b >= ctx.todayYear;
      const asDayMonth = b >= 1 && b <= 12 && isValidCalendarDate(2000, b, a);
      const ambiguous = asMonthYear && asDayMonth;
      if (asDayMonth) {
        // Infer year: the nearest occurrence that is not more than 60 days in the past.
        let year = ctx.todayYear;
        if (isValidCalendarDate(year, b, a) && daysBetween(ctx.today, toIsoDate(year, b, a)) < -60) year += 1;
        if (!isValidCalendarDate(year, b, a)) year += 1; // 29/02 on non-leap years
        out.push({
          start,
          end,
          raw: m[0],
          year,
          month: b,
          day: a,
          precision: 'DAY',
          base: 0.45,
          reasons: ambiguous ? ['YEAR_INFERRED', 'DAY_MONTH_OR_MONTH_YEAR'] : ['YEAR_INFERRED'],
          ambiguous,
        });
      }
      if (asMonthYear) {
        const year = 2000 + b;
        out.push({
          start,
          end,
          raw: m[0],
          year,
          month: a,
          day: daysInMonth(year, a),
          precision: 'MONTH',
          base: 0.5,
          reasons: ambiguous ? ['END_OF_MONTH', 'DAY_MONTH_OR_MONTH_YEAR'] : ['END_OF_MONTH'],
          ambiguous,
        });
      }
      return out;
    }),
  // 120626 / 12062026 — only trusted directly after an expiry label.
  (line, ctx) =>
    [...line.matchAll(new RegExp(`${NB}(\\d{2})(\\d{2})(\\d{4}|\\d{2})${NA}`, 'g'))].map((m) => {
      const { year, reason } = expandYear(m[3]!, ctx);
      return {
        start: m.index ?? 0,
        end: (m.index ?? 0) + m[0].length,
        raw: m[0],
        year,
        month: Number(m[2]),
        day: Number(m[1]),
        precision: 'DAY' as const,
        base: 0.45,
        reasons: ['COMPACT_DIGITS' as const, reason],
        ambiguous: false,
        requiresExpiryLabel: true,
      };
    }),
];

// ---------------------------------------------------------------------------
// OCR clean-up
// ---------------------------------------------------------------------------

/** Fix letters commonly misread inside digit groups: O→0, I/|→1. Returns the fixed line and whether anything changed. */
function fixOcrDigits(line: string): { text: string; changed: boolean } {
  const fixed = line.replace(/(?<=[0-9./-])[OI|](?=[0-9./-])|(?<=[0-9])[OI|]|[OI|](?=[0-9]{1,}[./-])/g, (c) =>
    c === 'O' ? '0' : '1',
  );
  return { text: fixed, changed: fixed !== line };
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

const EXPIRY_KINDS: ReadonlySet<DateLabelKind> = new Set(['USE_BY', 'BEST_BEFORE', 'EXPIRY']);

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

export function parseExpirationText(input: string | OcrLine[], options: ParseOptions): ExpirationParseResult {
  const today = options.today;
  const todayYear = parseIsoDate(today).year;
  const ctx: PatternContext = { today, todayYear };
  const lines: OcrLine[] = typeof input === 'string' ? input.split(/\r?\n/).map((text) => ({ text })) : input;

  const all: DateCandidate[] = [];
  let danglingLabel: LabelKind | null = null;

  lines.forEach((ocrLine, lineIndex) => {
    const normalized = normalizeText(ocrLine.text);
    if (!normalized) return;
    const { text: line, changed } = fixOcrDigits(normalized);
    const labels = findLabels(line);

    // Collect matches in pattern priority order, skipping overlaps.
    const taken: Array<[number, number]> = [];
    const matches: RawMatch[] = [];
    for (const pattern of PATTERNS) {
      const found = pattern(line, ctx);
      const accepted: RawMatch[] = [];
      for (const m of found) {
        if (taken.some(([s, e]) => m.start < e && m.end > s)) continue;
        accepted.push(m);
      }
      for (const m of accepted) taken.push([m.start, m.end]);
      matches.push(...accepted);
    }

    for (const m of matches) {
      if (!isValidCalendarDate(m.year, m.month, m.day)) continue;
      if (!plausibleYear(m.year, ctx)) continue;

      const preceding = labels.filter((l) => l.end <= m.start).at(-1);
      // Ignore a label if another date sits between it and this match.
      const labelOwnedByOther =
        preceding && matches.some((o) => o !== m && o.start >= preceding.end && o.end <= m.start);
      let kind: DateLabelKind = 'UNLABELED';
      const reasons = [...m.reasons];
      if (preceding && !labelOwnedByOther) {
        kind = preceding.kind;
      } else if (!preceding && danglingLabel) {
        kind = danglingLabel;
        reasons.push('LABEL_ON_PREVIOUS_LINE');
      }
      if (m.requiresExpiryLabel && !EXPIRY_KINDS.has(kind)) continue;

      let confidence = m.base;
      if (kind === 'USE_BY') reasons.push('LABEL_USE_BY');
      if (kind === 'BEST_BEFORE') reasons.push('LABEL_BEST_BEFORE');
      if (kind === 'EXPIRY') reasons.push('LABEL_EXPIRY');
      if (EXPIRY_KINDS.has(kind)) confidence += reasons.includes('LABEL_ON_PREVIOUS_LINE') ? 0.15 : 0.2;
      if (reasons.includes('DAY_MONTH_ORDER_ASSUMED')) confidence -= 0.03;
      if (m.ambiguous) confidence -= 0.15;
      if (changed && /[OI|]/.test(normalized.slice(m.start, m.end))) {
        reasons.push('OCR_CORRECTED');
        confidence -= 0.08;
      }
      const date = toIsoDate(m.year, m.month, m.day);
      if (daysBetween(today, date) < 0) reasons.push('IN_PAST');
      const ocrConfidence = ocrLine.confidence ?? 1;
      if (ocrConfidence < 0.6) reasons.push('LOW_OCR_CONFIDENCE');
      confidence *= 0.5 + 0.5 * ocrConfidence;

      all.push({
        date,
        precision: m.precision,
        kind,
        raw: m.raw.trim(),
        lineIndex,
        confidence: clamp01(confidence),
        ambiguous: m.ambiguous,
        reasons,
      });
    }

    // A label at the end of a line with no date after it applies to the next line.
    const lastLabel = labels.at(-1);
    const hasDateAfterLastLabel = lastLabel ? matches.some((m) => m.start >= lastLabel.end) : false;
    danglingLabel = lastLabel && !hasDateAfterLastLabel ? lastLabel.kind : null;
  });

  // Deduplicate identical (date, kind) pairs keeping the most confident.
  const dedup = new Map<string, DateCandidate>();
  for (const c of all) {
    const key = `${c.date}|${c.kind}|${c.precision}`;
    const prev = dedup.get(key);
    if (!prev || prev.confidence < c.confidence) dedup.set(key, c);
  }
  const unique = [...dedup.values()];

  const ignored = unique.filter((c) => c.kind === 'MANUFACTURED' || c.kind === 'LOT');
  const expiryRelevant = unique.filter((c) => c.kind !== 'MANUFACTURED' && c.kind !== 'LOT');
  const labeled = expiryRelevant.filter((c) => EXPIRY_KINDS.has(c.kind));
  const pool = labeled.length > 0 ? labeled : expiryRelevant;

  const sorted = [...pool].sort((a, b) => b.confidence - a.confidence || b.date.localeCompare(a.date));
  const others = expiryRelevant.filter((c) => !pool.includes(c)).sort((a, b) => b.confidence - a.confidence);
  const candidates = [...sorted, ...others];

  if (sorted.length === 0) {
    return { status: 'NONE', best: null, candidates, ignored, suggestedDateType: 'UNSPECIFIED', requiresConfirmation: true };
  }

  let best = sorted[0]!;
  const distinctDates = new Set(sorted.map((c) => c.date));
  let ambiguous = best.ambiguous;

  if (labeled.length === 0 && distinctDates.size > 1) {
    // Several unlabeled dates (e.g. production + expiry). The latest is the most likely expiry, but ask.
    best = [...sorted].sort((a, b) => b.date.localeCompare(a.date) || b.confidence - a.confidence)[0]!;
    ambiguous = true;
  } else if (distinctDates.size > 1) {
    const runnerUp = sorted.find((c) => c.date !== best.date);
    if (runnerUp && best.confidence - runnerUp.confidence < 0.1) ambiguous = true;
  }

  const ordered = [best, ...candidates.filter((c) => c !== best)];
  const suggestedDateType: ExpirationDateType =
    best.kind === 'USE_BY' ? 'USE_BY' : best.kind === 'BEST_BEFORE' ? 'BEST_BEFORE' : 'UNSPECIFIED';
  const status: ParseStatus = ambiguous ? 'AMBIGUOUS' : best.confidence >= 0.7 ? 'CONFIDENT' : 'LOW_CONFIDENCE';

  return { status, best, candidates: ordered, ignored, suggestedDateType, requiresConfirmation: true };
}
