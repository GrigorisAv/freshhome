import { describe, expect, it } from 'vitest';
import { categorizeProductName } from './categorize.js';
import { addDays, daysBetween, formatDisplayDate, todayInTimeZone } from './dates.js';
import { parseGs1 } from './gs1.js';
import { computeBatchStatus, isLowStock, usableQuantity } from './inventory-status.js';
import { createHouseholdSchema, joinHouseholdSchema, registerSchema } from './schemas.js';

describe('dates', () => {
  it('computes today in Athens across the UTC midnight boundary', () => {
    // 22:30 UTC on 29 Nov is 00:30 on 30 Nov in Athens (UTC+2).
    expect(todayInTimeZone('Europe/Athens', new Date('2026-11-29T22:30:00Z'))).toBe('2026-11-30');
    expect(todayInTimeZone('UTC', new Date('2026-11-29T22:30:00Z'))).toBe('2026-11-29');
  });
  it('day arithmetic is DST-safe', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2); // EU DST change on 29 March
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('formats DD/MM/YYYY', () => {
    expect(formatDisplayDate('2026-06-05')).toBe('05/06/2026');
  });
});

describe('categorizeProductName', () => {
  it.each([
    ['Γάλα φρέσκο', 'DAIRY'],
    ['ΓΙΑΟΥΡΤΙ ΣΤΡΑΓΓΙΣΤΟ', 'DAIRY'],
    ['Αυγά', 'DAIRY'],
    ['Χυμός πορτοκάλι', 'BEVERAGES'],
    ['Παγωτό βανίλια', 'FROZEN'],
    ['Μελιτζάνες', 'PRODUCE'],
    ['Μέλι', 'PANTRY'],
    ['Ψωμί τοστ', 'BAKERY'],
    ['Κοτόπουλο φιλέτο', 'MEAT_FISH'],
    ['Απορρυπαντικό πιάτων', 'CLEANING'],
    ['Χαρτί υγείας', 'PERSONAL_CARE'],
    ['Toilet paper', 'PERSONAL_CARE'],
    ['Shampoo', 'PERSONAL_CARE'],
    ['Μπαταρίες', 'OTHER'],
  ])('%s → %s', (name, category) => {
    expect(categorizeProductName(name)).toBe(category);
  });
});

describe('parseGs1', () => {
  it('parses human-readable element strings', () => {
    expect(parseGs1('(01)09501101530003(17)270612(10)AB12')).toEqual({
      gtin: '09501101530003',
      expiration: '2027-06-12',
      lot: 'AB12',
    });
  });
  it('parses raw FNC1-separated payloads and day 00 as end of month', () => {
    expect(parseGs1(']d2010950110153000315270200\u001d10LOT7')).toEqual({
      gtin: '09501101530003',
      bestBefore: '2027-02-28',
      lot: 'LOT7',
    });
  });
  it('returns null for an ordinary EAN-13', () => {
    expect(parseGs1('5201234567890')).toBeNull();
  });
});

describe('inventory status', () => {
  const today = '2026-11-29';
  it.each([
    [{ quantity: 1, expiresOn: '2026-11-28' }, 'EXPIRED'],
    [{ quantity: 1, expiresOn: '2026-11-29' }, 'EXPIRING_TODAY'],
    [{ quantity: 1, expiresOn: '2026-12-02' }, 'EXPIRING_SOON'],
    [{ quantity: 1, expiresOn: '2026-12-10' }, 'AVAILABLE'],
    [{ quantity: 1, expiresOn: null }, 'AVAILABLE'],
    [{ quantity: 0, expiresOn: '2026-12-10' }, 'CONSUMED'],
    [{ quantity: 1, expiresOn: '2026-12-10', discardedAt: new Date() }, 'DISCARDED'],
  ] as const)('%o → %s', (batch, status) => {
    expect(computeBatchStatus(batch, today)).toBe(status);
  });
  it('usable quantity excludes expired batches and keeps batches separate', () => {
    const batches = [
      { quantity: 1, expiresOn: '2026-12-01' },
      { quantity: 1, expiresOn: '2026-11-20' },
      { quantity: 2, expiresOn: null },
    ];
    expect(usableQuantity(batches, today)).toBe(3);
    expect(isLowStock(1, 2)).toBe(true);
    expect(isLowStock(2, 2)).toBe(false);
    expect(isLowStock(0, null)).toBe(false);
  });
});

describe('schemas', () => {
  it('normalizes email and defaults locale to Greek', () => {
    const r = registerSchema.parse({ email: '  Maria@Example.COM ', password: 'correct horse', displayName: 'Μαρία', acceptTerms: true });
    expect(r.email).toBe('maria@example.com');
    expect(r.locale).toBe('el');
  });
  it('rejects short passwords with an i18n key', () => {
    const r = registerSchema.safeParse({ email: 'a@b.gr', password: 'short', displayName: 'A' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('validation.passwordTooShort');
  });
  it('normalizes invite codes', () => {
    expect(joinHouseholdSchema.parse({ code: 'abcd-ef23' }).code).toBe('ABCDEF23');
    expect(joinHouseholdSchema.safeParse({ code: 'ABCD-EF0I' }).success).toBe(false);
  });
  it('validates timezones', () => {
    expect(createHouseholdSchema.parse({ name: 'Σπίτι' }).timezone).toBe('Europe/Athens');
    expect(createHouseholdSchema.safeParse({ name: 'Σπίτι', timezone: 'Mars/Olympus' }).success).toBe(false);
  });
});

describe('terms acceptance', () => {
  it('sign-up needs an explicit true, never a default', () => {
    const base = { email: 'a@b.gr', password: 'correct horse', displayName: 'A' };
    expect(registerSchema.safeParse(base).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
    const r = registerSchema.safeParse({ ...base, acceptTerms: false });
    expect(r.error?.issues[0]?.message).toBe('validation.acceptTerms');
    expect(registerSchema.safeParse({ ...base, acceptTerms: true }).success).toBe(true);
  });
});
