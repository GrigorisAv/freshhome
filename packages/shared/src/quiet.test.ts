import { describe, expect, it } from 'vitest';
import { isWithinQuietHours, localMinutes, minutesOfDay } from './dates.js';

describe('quiet hours', () => {
  it('parses times', () => {
    expect(minutesOfDay('00:00')).toBe(0);
    expect(minutesOfDay('09:30')).toBe(570);
    expect(() => minutesOfDay('24:00')).toThrow();
  });
  it('handles ranges that wrap past midnight', () => {
    expect(isWithinQuietHours(minutesOfDay('23:00'), '22:00', '08:00')).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('07:59'), '22:00', '08:00')).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('08:00'), '22:00', '08:00')).toBe(false);
    expect(isWithinQuietHours(minutesOfDay('13:00'), '12:00', '14:00')).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('14:00'), '12:00', '14:00')).toBe(false);
    expect(isWithinQuietHours(600, null, '08:00')).toBe(false);
  });
  it('reads local time in a timezone (Athens is UTC+2 in winter)', () => {
    expect(localMinutes('Europe/Athens', new Date('2026-12-01T07:15:00Z'))).toBe(9 * 60 + 15);
    expect(localMinutes('Europe/Athens', new Date('2026-12-01T22:30:00Z'))).toBe(30);
  });
});
