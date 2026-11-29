import { describe, expect, it } from 'vitest';
import { monthFromWord, parseExpirationText } from './expiration-parser.js';

const today = '2026-11-29';
const parse = (text: string | Array<{ text: string; confidence?: number }>) => parseExpirationText(text, { today });

describe('parseExpirationText — formats', () => {
  it.each([
    ['ΑΝΑΛΩΣΗ ΕΩΣ 12/06/2027', '2027-06-12'],
    ['EXP 12.06.2027', '2027-06-12'],
    ['BB 12-06-2027', '2027-06-12'],
    ['Best before 2027-06-12', '2027-06-12'],
    ['USE BY 12/06/27', '2027-06-12'],
    ['EXP 12 JUN 2027', '2027-06-12'],
    ['Ανάλωση έως 12 Ιουνίου 2027', '2027-06-12'],
    ['ΛΗΞΗ 3 ΔΕΚ 26', '2026-12-03'],
  ])('%s → %s', (text, expected) => {
    const r = parse(text);
    expect(r.best?.date).toBe(expected);
    expect(r.best?.precision).toBe('DAY');
    expect(r.requiresConfirmation).toBe(true);
  });

  it('month + year → end of month, month precision', () => {
    const r = parse('BBE 06/2027');
    expect(r.best?.date).toBe('2027-06-30');
    expect(r.best?.precision).toBe('MONTH');
    expect(r.best?.reasons).toContain('END_OF_MONTH');
  });

  it('month name + year', () => {
    const r = parse('Best before end: FEB 2028');
    expect(r.best?.date).toBe('2028-02-29');
    expect(r.best?.precision).toBe('MONTH');
    expect(r.suggestedDateType).toBe('BEST_BEFORE');
  });

  it('Greek month name + year', () => {
    expect(parse('ΑΝΑΛΩΣΗ ΚΑΤΑ ΠΡΟΤΙΜΗΣΗ ΠΡΙΝ ΑΠΟ ΤΕΛΟΣ ΜΑΡΤΙΟΥ 2027').best?.date).toBe('2027-03-31');
  });

  it('accepts accented and lowercase Greek', () => {
    const r = parse('ανάλωση έως: 05.12.2026');
    expect(r.best?.date).toBe('2026-12-05');
    expect(r.best?.kind).toBe('USE_BY');
    expect(r.suggestedDateType).toBe('USE_BY');
  });

  it('compact digits only with an expiry label', () => {
    expect(parse('EXP 120627').best?.date).toBe('2027-06-12');
    expect(parse('120627').best).toBeNull();
  });
});

describe('parseExpirationText — label semantics', () => {
  it('distinguishes best-before Greek phrase from use-by', () => {
    const r = parse('Ανάλωση κατά προτίμηση πριν από 01/03/2027');
    expect(r.best?.kind).toBe('BEST_BEFORE');
    expect(r.suggestedDateType).toBe('BEST_BEFORE');
  });

  it('ignores manufacturing date and picks expiry', () => {
    const r = parse('ΠΑΡ. 20/11/2026 ΛΗΞΗ 20/05/2027');
    expect(r.best?.date).toBe('2027-05-20');
    expect(r.ignored.map((c) => c.date)).toContain('2026-11-20');
    expect(r.ignored[0]?.kind).toBe('MANUFACTURED');
    expect(r.status).toBe('CONFIDENT');
  });

  it('ignores lot numbers that look like dates', () => {
    const r = parse('LOT 12/06/27\nEXP 01/09/2027');
    expect(r.best?.date).toBe('2027-09-01');
    expect(r.candidates.find((c) => c.date === '2027-06-12')).toBeUndefined();
  });

  it('applies a label from the previous line', () => {
    const r = parse('ΗΜΕΡΟΜΗΝΙΑ ΛΗΞΗΣ\n14/02/2027');
    expect(r.best?.date).toBe('2027-02-14');
    expect(r.best?.kind).toBe('EXPIRY');
    expect(r.best?.reasons).toContain('LABEL_ON_PREVIOUS_LINE');
  });

  it('does not treat EXPRESS as EXP', () => {
    const r = parse('EXPRESS 12/06/2027');
    expect(r.best?.kind).toBe('UNLABELED');
  });
});

describe('parseExpirationText — ambiguity and safety', () => {
  it('returns NONE and no invented date when nothing is found', () => {
    const r = parse('ΦΡΕΣΚΟ ΓΑΛΑ 1L 3.5%');
    expect(r.status).toBe('NONE');
    expect(r.best).toBeNull();
  });

  it('MM/YY resolves to end of month when DD/MM is impossible', () => {
    const r = parse('ΑΝΑΛΩΣΗ ΕΩΣ 06/27');
    expect(r.best?.date).toBe('2027-06-30');
    expect(r.best?.precision).toBe('MONTH');
  });

  it('flags DD/MM vs MM/YY ambiguity when both readings are valid', () => {
    // In 2030, "05/30" could be 5 May… no: month 30 is invalid. "05/31"? also invalid.
    // Use a year where YY ≤ 12: today 2011 is outside our horizon, so simulate a far-future household clock.
    const r = parseExpirationText('EXP 05/11', { today: '2010-06-01' });
    expect(r.status).toBe('AMBIGUOUS');
    const dates = r.candidates.map((c) => c.date);
    expect(dates).toContain('2010-11-05'); // 5 November
    expect(dates).toContain('2011-05-31'); // May 2011
    expect(r.candidates.every((c) => c.ambiguous)).toBe(true);
  });

  it('day/month without year infers the upcoming year', () => {
    const r = parse('ΑΝΑΛΩΣΗ ΕΩΣ 05/12');
    // 5 December — today is 29 Nov 2026, so 2026; also plausible as May 2012? No: 2012 is out of range.
    expect(r.best?.date).toBe('2026-12-05');
    expect(r.best?.reasons).toContain('YEAR_INFERRED');
    expect(r.status).not.toBe('CONFIDENT');
  });

  it('day/month far in the past rolls to next year', () => {
    expect(parse('USE BY 03/02').best?.date).toBe('2027-02-03');
  });

  it('two unlabeled dates are ambiguous; later date suggested', () => {
    const r = parse('10/11/2026\n10/05/2027');
    expect(r.status).toBe('AMBIGUOUS');
    expect(r.best?.date).toBe('2027-05-10');
  });

  it('two conflicting labeled dates are ambiguous', () => {
    const r = parse('EXP 10/05/2027\nEXP 11/05/2027');
    expect(r.status).toBe('AMBIGUOUS');
  });

  it('rejects impossible calendar dates', () => {
    expect(parse('EXP 31/02/2027').best).toBeNull();
    expect(parse('EXP 32/01/2027').best).toBeNull();
  });

  it('rejects implausible years', () => {
    expect(parse('EXP 12/06/1999').best).toBeNull();
    expect(parse('EXP 12/06/2099').best).toBeNull();
  });

  it('keeps past dates but marks them', () => {
    const r = parse('EXP 01/11/2026');
    expect(r.best?.date).toBe('2026-11-01');
    expect(r.best?.reasons).toContain('IN_PAST');
  });

  it('corrects common OCR letter/digit confusion and lowers confidence', () => {
    const clean = parse('EXP 10/06/2027');
    const noisy = parse('EXP 1O/O6/2O27');
    expect(noisy.best?.date).toBe('2027-06-10');
    expect(noisy.best?.reasons).toContain('OCR_CORRECTED');
    expect(noisy.best!.confidence).toBeLessThan(clean.best!.confidence);
  });

  it('low OCR confidence reduces candidate confidence', () => {
    const r = parse([{ text: 'EXP 10/06/2027', confidence: 0.3 }]);
    expect(r.best?.reasons).toContain('LOW_OCR_CONFIDENCE');
    expect(r.status).toBe('LOW_CONFIDENCE');
  });

  it('assumes day-first order and records it', () => {
    const r = parse('EXP 04/05/2027');
    expect(r.best?.date).toBe('2027-05-04');
    expect(r.best?.reasons).toContain('DAY_MONTH_ORDER_ASSUMED');
  });
});

describe('monthFromWord', () => {
  it('requires unambiguous prefixes', () => {
    expect(monthFromWord('ΙΟΥΝ')).toBe(6);
    expect(monthFromWord('ΙΟΥΛ')).toBe(7);
    expect(monthFromWord('ΙΟΥ')).toBeNull();
    expect(monthFromWord('SEPT')).toBe(9);
    expect(monthFromWord('MARGARINE')).toBeNull();
    expect(monthFromWord('ΜΑΙ')).toBe(5);
  });
});
