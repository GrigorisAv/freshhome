import { describe, expect, it } from 'vitest';
import { type CatalogueProduct, compareList, linePrice, matchTokens, MIN_QUERY_SCORE, parseSize, queryScore, sameWord } from './prices.js';

const P = (id: string, name: string, categoryCode: CatalogueProduct['categoryCode'], prices: Record<string, number>, extra: Partial<CatalogueProduct> = {}): CatalogueProduct => {
  const size = parseSize(name);
  return { id, name, brand: null, barcode: null, categoryCode, sizeAmount: size?.amount ?? null, sizeUnit: size?.unit ?? null, prices, ...extra };
};
const chains = [
  { code: 'sklavenitis', name: 'Σκλαβενίτης' },
  { code: 'ab', name: 'ΑΒ Βασιλόπουλος' },
  { code: 'lidl', name: 'Lidl' },
];

describe('price matching: words and sizes', () => {
  it('reads words without accents, sizes or filler', () => {
    expect(matchTokens('Γάλα Φρέσκο Πλήρες 1λτ')).toEqual(['ΓΑΛΑ', 'ΦΡΕΣΚΟ', 'ΠΛΗΡΕΣ']);
    expect(matchTokens('Ντομάτες εγχώριες 500 γρ')).toEqual(['ΝΤΟΜΑΤΕΣ', 'ΕΓΧΩΡΙΕΣ']);
    expect(matchTokens('Νερό 6x1,5L')).toEqual(['ΝΕΡΟ']);
  });

  it('treats singular/plural and short forms as the same word, but not different words', () => {
    expect(sameWord('ΝΤΟΜΑΤΑ', 'ΝΤΟΜΑΤΕΣ')).toBe(true);
    expect(sameWord('ΓΑΛΑ', 'ΓΑΛΑΚΤΟΣ')).toBe(true);
    expect(sameWord('ΚΑΦΕ', 'ΚΑΦΕΣ')).toBe(true);
    expect(sameWord('ΤΥΡΙ', 'ΤΥΡΟΠΙΤΑ')).toBe(false);
    expect(sameWord('ΜΗΛΑ', 'ΜΕΛΙ')).toBe(false);
  });

  it('parses package sizes in Greek and Latin units', () => {
    expect(parseSize('Γάλα Φρέσκο 1λτ')).toEqual({ amount: 1000, unit: 'ml' });
    expect(parseSize('Ελαιόλαδο 1,5 Λ')).toEqual({ amount: 1500, unit: 'ml' });
    expect(parseSize('Φέτα ΠΟΠ 400γρ')).toEqual({ amount: 400, unit: 'g' });
    expect(parseSize('Ρύζι 1 κιλό')).toEqual({ amount: 1000, unit: 'g' });
    expect(parseSize('Νερό 6x1.5L')).toEqual({ amount: 9000, unit: 'ml' });
    expect(parseSize('Αυγά 10 τεμ')).toEqual({ amount: 10, unit: 'pcs' });
    expect(parseSize('Μπανάνες')).toBeNull();
  });

  it('prefers the product that is what was written over one that merely mentions it', () => {
    const q = matchTokens('Γάλα');
    const milk = queryScore(q, 'DAIRY', { words: matchTokens('Γάλα φρέσκο πλήρες 1λτ'), categoryCode: 'DAIRY' });
    const chocolate = queryScore(q, 'DAIRY', { words: matchTokens('Σοκολάτα γάλακτος 100γρ'), categoryCode: 'PANTRY' });
    expect(milk).toBeGreaterThanOrEqual(MIN_QUERY_SCORE);
    expect(milk).toBeGreaterThan(chocolate);
    expect(chocolate).toBeLessThan(MIN_QUERY_SCORE);
  });
});

describe('price matching: line prices', () => {
  it('multiplies packages, and is proportional for weights when the pack size is known', () => {
    expect(linePrice({ quantity: 2, unit: 'PIECE' }, { sizeAmount: null, sizeUnit: null }, 150)).toEqual({ cents: 300, approximate: false });
    expect(linePrice({ quantity: 1.5, unit: 'KG' }, { sizeAmount: 1000, sizeUnit: 'g' }, 200)).toEqual({ cents: 300, approximate: true });
    expect(linePrice({ quantity: 2, unit: 'L' }, { sizeAmount: 1000, sizeUnit: 'ml' }, 129)).toEqual({ cents: 258, approximate: false });
    expect(linePrice({ quantity: 1, unit: 'KG' }, { sizeAmount: null, sizeUnit: null }, 250)).toEqual({ cents: 250, approximate: true });
  });
});

describe('price comparison of a list', () => {
  const catalogue = {
    milk: [
      P('m1', 'Γάλα φρέσκο πλήρες ΔΕΛΤΑ 1λτ', 'DAIRY', { sklavenitis: 159, ab: 169, lidl: 155 }, { brand: 'ΔΕΛΤΑ' }),
      P('m2', 'Γάλα φρέσκο πλήρες ΟΛΥΜΠΟΣ 1λτ', 'DAIRY', { ab: 165 }, { brand: 'ΟΛΥΜΠΟΣ' }),
      P('c1', 'Σοκολάτα γάλακτος 100γρ', 'PANTRY', { sklavenitis: 120, ab: 130, lidl: 99 }),
    ],
    feta: [
      P('f1', 'Φέτα ΠΟΠ ΔΩΔΩΝΗ 400γρ', 'DAIRY', { sklavenitis: 549, ab: 589 }, { barcode: '5201004021432' }),
      P('f2', 'Φέτα ΠΟΠ Lidl 400γρ', 'DAIRY', { lidl: 449 }),
    ],
    coffee: [P('k1', 'Καφές ελληνικός 194γρ', 'PANTRY', { sklavenitis: 299, ab: 319, lidl: 279 })],
  };
  const items = [
    { id: 'i-milk', name: 'Γάλα', quantity: 2, unit: 'PIECE', categoryCode: 'DAIRY' as const, barcodes: [] },
    { id: 'i-feta', name: 'Φέτα', quantity: 1, unit: 'PIECE', categoryCode: 'DAIRY' as const, barcodes: ['5201004021432'] },
    { id: 'i-coffee', name: 'Καφές ελληνικός', quantity: 1, unit: 'PIECE', categoryCode: 'PANTRY' as const, barcodes: [] },
    { id: 'i-x', name: 'Ταχίνι βιολογικό', quantity: 1, unit: 'PIECE', categoryCode: 'PANTRY' as const, barcodes: [] },
  ];
  const run = () =>
    compareList({
      items,
      candidates: { 'i-milk': catalogue.milk, 'i-feta': catalogue.feta, 'i-coffee': catalogue.coffee, 'i-x': [] },
      chains,
      pricesAsOf: '2026-12-28',
      attribution: 'Data for Greece',
    });

  it('totals each chain, ranks the cheapest first and states the saving', () => {
    const r = run();
    const by = Object.fromEntries(r.chains.map((c) => [c.chainCode, c]));
    // Milk: the brand sold by all three chains is the reference (like-for-like), not the chocolate.
    expect(by['sklavenitis']!.lines.find((l) => l.itemId === 'i-milk')!.product!.name).toContain('ΔΕΛΤΑ');
    // Sklavenitis: milk 2×159 + feta 549 + coffee 299 = 1166
    expect(by['sklavenitis']!.totalCents).toBe(1166);
    // AB: 2×169 + 589 + 319 = 1246
    expect(by['ab']!.totalCents).toBe(1246);
    // Lidl: 2×155 + substitute feta 449 + 279 = 1038 — cheapest
    expect(by['lidl']!.totalCents).toBe(1038);
    expect(r.cheapestChainCode).toBe('lidl');
    expect(r.chains.map((c) => c.chainCode)).toEqual(['lidl', 'sklavenitis', 'ab']);
    expect(r.savingsCents).toBe(1246 - 1038);
    expect(r.comparedItems).toBe(3);
  });

  it('uses the linked barcode for the exact product and marks a similar product as a substitute', () => {
    const r = run();
    const lidlFeta = r.chains.find((c) => c.chainCode === 'lidl')!.lines.find((l) => l.itemId === 'i-feta')!;
    expect(lidlFeta.status).toBe('SUBSTITUTE');
    expect(lidlFeta.product!.name).toBe('Φέτα ΠΟΠ Lidl 400γρ');
    const skFeta = r.chains.find((c) => c.chainCode === 'sklavenitis')!.lines.find((l) => l.itemId === 'i-feta')!;
    expect(skFeta.status).toBe('EXACT');
    expect(skFeta.product!.name).toContain('ΔΩΔΩΝΗ');
  });

  it('lists items that are in no chain, and never prices them', () => {
    const r = run();
    expect(r.notInCatalogue).toEqual([{ itemId: 'i-x', itemName: 'Ταχίνι βιολογικό' }]);
    expect(r.chains.every((c) => c.lines.every((l) => l.itemId !== 'i-x'))).toBe(true);
  });

  it('a chain missing an item gets a clearly marked estimate so totals compare fairly, and too-incomplete chains rank last', () => {
    const r = compareList({
      items: items.slice(0, 3),
      candidates: { 'i-milk': catalogue.milk, 'i-feta': [catalogue.feta[0]!], 'i-coffee': catalogue.coffee },
      chains: [...chains, { code: 'tiny', name: 'Μικρό μάρκετ' }],
      pricesAsOf: null,
      attribution: null,
    });
    const lidl = r.chains.find((c) => c.chainCode === 'lidl')!;
    const feta = lidl.lines.find((l) => l.itemId === 'i-feta')!;
    expect(feta.status).toBe('MISSING');
    expect(feta.product).toBeNull();
    expect(feta.lineCents).toBe(Math.round((549 + 589) / 2)); // median elsewhere, as an estimate
    expect(lidl.comparableCents).toBe(lidl.totalCents + feta.lineCents!);
    // The chain with none of the items is ranked last and can't be "the cheapest".
    expect(r.chains.at(-1)!.chainCode).toBe('tiny');
    expect(r.cheapestChainCode).not.toBe('tiny');
  });

  it('says when there is no price data at all', () => {
    const r = compareList({ items, candidates: {}, chains: [], pricesAsOf: null, attribution: null });
    expect(r.noData).toBe(true);
    expect(r.cheapestChainCode).toBeNull();
  });
});
