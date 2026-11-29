import { describe, expect, it } from 'vitest';
import { isValidGtin, normalizeBarcode } from './barcode.js';

describe('barcodes', () => {
  it('validates check digits', () => {
    expect(isValidGtin('5201054017524')).toBe(true); // EAN-13
    expect(isValidGtin('5201054017525')).toBe(false); // one digit off
    expect(isValidGtin('96385074')).toBe(true); // EAN-8
    expect(isValidGtin('036000291452')).toBe(true); // UPC-A
    expect(isValidGtin('12345')).toBe(false);
    expect(isValidGtin('52010540175a4')).toBe(false);
  });
  it('normalizes to the form used for lookups', () => {
    expect(normalizeBarcode(' 5201054017524 ')).toBe('5201054017524');
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
    expect(normalizeBarcode('05201054017524')).toBe('5201054017524');
    expect(normalizeBarcode('5201054017525')).toBeNull();
  });
});
