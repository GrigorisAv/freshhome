/**
 * Minimal GS1 element-string parser for barcodes that carry dates
 * (GS1 DataMatrix / GS1-128 / QR with GS1 syntax). Ordinary EAN-13/UPC
 * barcodes never contain dates — callers must not assume they do.
 *
 * Supported AIs: 01 GTIN, 10 batch/lot, 11 production date, 15 best before,
 * 16 sell by, 17 expiration. Day "00" means end of month per GS1 spec.
 */
import { daysInMonth, isValidCalendarDate, toIsoDate, type IsoDate } from './dates.js';

export interface Gs1Data {
  gtin?: string;
  lot?: string;
  productionDate?: IsoDate;
  bestBefore?: IsoDate;
  sellBy?: IsoDate;
  expiration?: IsoDate;
}

const GS = '\u001d';
const FIXED_LENGTH: Record<string, number> = { '01': 14, '11': 6, '15': 6, '16': 6, '17': 6 };
const VARIABLE = new Set(['10']);

function yymmddToIso(v: string): IsoDate | undefined {
  if (!/^\d{6}$/.test(v)) return undefined;
  const yy = Number(v.slice(0, 2));
  const month = Number(v.slice(2, 4));
  let day = Number(v.slice(4, 6));
  // GS1 century rule simplified for a 2000–2099 product horizon.
  const year = 2000 + yy;
  if (month < 1 || month > 12) return undefined;
  if (day === 0) day = daysInMonth(year, month);
  return isValidCalendarDate(year, month, day) ? toIsoDate(year, month, day) : undefined;
}

function assign(out: Gs1Data, ai: string, value: string): void {
  switch (ai) {
    case '01':
      out.gtin = value;
      break;
    case '10':
      out.lot = value;
      break;
    case '11': {
      const d = yymmddToIso(value);
      if (d) out.productionDate = d;
      break;
    }
    case '15': {
      const d = yymmddToIso(value);
      if (d) out.bestBefore = d;
      break;
    }
    case '16': {
      const d = yymmddToIso(value);
      if (d) out.sellBy = d;
      break;
    }
    case '17': {
      const d = yymmddToIso(value);
      if (d) out.expiration = d;
      break;
    }
  }
}

/** Returns null when the payload is not a recognisable GS1 element string. */
export function parseGs1(payload: string): Gs1Data | null {
  let s = payload.trim();
  if (!s) return null;
  // Symbology identifiers like "]d2" / "]C1" / "]Q3".
  s = s.replace(/^\][A-Za-z]\d/, '');
  const out: Gs1Data = {};

  // Human-readable form: (01)09501101530003(17)260612(10)AB12
  if (s.startsWith('(')) {
    const re = /\((\d{2,4})\)([^(]+)/g;
    let found = false;
    for (const m of s.matchAll(re)) {
      found = true;
      assign(out, m[1]!, m[2]!.trim());
    }
    return found && Object.keys(out).length > 0 ? out : null;
  }

  // Raw form with FNC1 as GS (0x1D) separators.
  let i = 0;
  let parsedAny = false;
  while (i < s.length) {
    if (s[i] === GS) {
      i++;
      continue;
    }
    const ai = s.slice(i, i + 2);
    if (ai in FIXED_LENGTH) {
      const len = FIXED_LENGTH[ai]!;
      const value = s.slice(i + 2, i + 2 + len);
      if (value.length !== len || !/^\d+$/.test(value)) return parsedAny ? out : null;
      assign(out, ai, value);
      parsedAny = true;
      i += 2 + len;
    } else if (VARIABLE.has(ai)) {
      const end = s.indexOf(GS, i + 2);
      const value = end === -1 ? s.slice(i + 2) : s.slice(i + 2, end);
      assign(out, ai, value.slice(0, 20));
      parsedAny = true;
      i = end === -1 ? s.length : end + 1;
    } else {
      // Unknown AI: stop rather than guess its length.
      break;
    }
  }
  return parsedAny && (out.expiration || out.bestBefore || out.sellBy || out.productionDate || out.lot) ? out : null;
}
