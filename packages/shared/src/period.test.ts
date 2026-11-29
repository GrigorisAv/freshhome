import { describe, expect, it } from 'vitest';
import { isoWeekday, periodRange } from './dates.js';

describe('periodRange', () => {
  it('weeks start on Monday', () => {
    expect(isoWeekday('2026-11-30')).toBe(0); // Monday
    expect(periodRange('2026-11-29', 'WEEK')).toEqual({ start: '2026-11-23', end: '2026-11-29' }); // Sunday
    expect(periodRange('2026-11-30', 'WEEK')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(periodRange('2026-11-30', 'WEEK', -1)).toEqual({ start: '2026-11-23', end: '2026-11-29' });
  });
  it('months are calendar months, across year boundaries and leap years', () => {
    expect(periodRange('2026-11-29', 'MONTH')).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(periodRange('2026-01-15', 'MONTH', -1)).toEqual({ start: '2025-12-01', end: '2025-12-31' });
    expect(periodRange('2028-03-10', 'MONTH', -1)).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(periodRange('2026-03-31', 'MONTH', -13)).toEqual({ start: '2025-02-01', end: '2025-02-28' });
  });
});
