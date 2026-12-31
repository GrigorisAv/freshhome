import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PriceImportService, priceToCents } from '../src/prices/price-import.service.js';
import { base32Decode, currentStep, hotp } from '../src/auth/totp.js';
import { client, makeSuperAdmin, registerUser, startTestApp, type TestContext } from './helpers.js';

// The sample file has invented prices, used only to test the import and the comparison.
const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = readFileSync(path.resolve(here, '../../test/fixtures/prices-sample.csv'), 'utf8');

let ctx: TestContext;
let api: ReturnType<typeof client>;
before(async () => {
  ctx = await startTestApp({ BILLING_ENABLED: 'false' });
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

describe('supermarket price comparison', () => {
  it('reads prices written the Greek or the English way', () => {
    assert.equal(priceToCents('1,59'), 159);
    assert.equal(priceToCents('1.59 €'), 159);
    assert.equal(priceToCents('1.234,50'), 123450);
    assert.equal(priceToCents(''), null);
    assert.equal(priceToCents('δωρεάν'), null);
  });

  it('says there is no price data before anything is imported', async () => {
    await ctx.prisma.appSetting.upsert({ where: { key: 'registration' }, create: { key: 'registration', value: { open: true } }, update: { value: { open: true } } });
    const u = await registerUser(api);
    const h = await api('POST', '/households', { token: u.token, body: { name: 'Σπίτι' } });
    const lists = await api('GET', `/households/${h.body.id}/lists`, { token: u.token });
    const r = await api('GET', `/lists/${lists.body[0].id}/price-comparison`, { token: u.token });
    assert.equal(r.status, 200);
    assert.equal(r.body.noData, true);
  });

  it('imports a Greek CSV: chains, products, newest price per chain, bad rows reported', async () => {
    const importer = ctx.app.get(PriceImportService);
    const r = await importer.importCsv(SAMPLE, { source: 'sample', attribution: 'Δείγμα (επινοημένες τιμές)', fileName: 'prices-sample.csv' });
    assert.equal(r.rows, 12);
    assert.equal(r.chains, 3);
    assert.equal(r.skipped, 1);
    assert.match(r.problems[0]!, /no valid price/);
    assert.equal(r.latestOn, '2026-12-28');
    const lidl = await ctx.prisma.priceChain.findUniqueOrThrow({ where: { code: 'lidl' } });
    const milk = await ctx.prisma.priceProduct.findFirstOrThrow({ where: { barcode: '5201000000017' } });
    const q = await ctx.prisma.priceQuote.findUniqueOrThrow({ where: { productId_chainId: { productId: milk.id, chainId: lidl.id } } });
    assert.equal(q.priceCents, 155, 'the newer 28/12 price, not the 01/12 one');
    assert.equal(milk.sizeAmount?.toString(), '1000');
    assert.equal(milk.sizeUnit, 'ml');

    // Importing an older file afterwards does not overwrite the newer price.
    await importer.importCsv('Προϊόν;Μάρκα;Barcode;Αλυσίδα;Τιμή;Ημερομηνία\nΓάλα φρέσκο πλήρες 1λτ;ΔΕΛΤΑ;5201000000017;LIDL;1,29;01/11/2026', { source: 'sample', attribution: 'x' });
    const again = await ctx.prisma.priceQuote.findUniqueOrThrow({ where: { productId_chainId: { productId: milk.id, chainId: lidl.id } } });
    assert.equal(again.priceCents, 155);
  });

  it('compares a list: cheapest chain, exact products, substitutes and items not in the catalogue', async () => {
    const u = await registerUser(api);
    const h = await api('POST', '/households', { token: u.token, body: { name: 'Σπίτι 2' } });
    const lists = await api('GET', `/households/${h.body.id}/lists`, { token: u.token });
    const listId = lists.body[0].id;
    for (const [name, quantity] of [['Γάλα', 2], ['Φέτα', 1], ['Καφές ελληνικός', 1], ['Ταχίνι', 1]] as const) {
      const r = await api('POST', `/lists/${listId}/items`, { token: u.token, body: { name, quantity } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const r = await api('GET', `/lists/${listId}/price-comparison`, { token: u.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = r.body;
    assert.equal(c.noData, false);
    assert.equal(c.comparedItems, 3);
    assert.equal(c.pricesAsOf, '2026-12-28');
    assert.deepEqual(c.notInCatalogue.map((i: { itemName: string }) => i.itemName), ['Ταχίνι']);
    const by = Object.fromEntries(c.chains.map((x: { chainCode: string }) => [x.chainCode, x]));
    // Lidl: milk 2×1.55 + feta (substitute PILOS) 4.49 + coffee 2.79 = 10.38
    assert.equal(by.lidl.totalCents, 1038);
    assert.equal(by.lidl.substitutes, 1);
    assert.equal(by.sklavenitis.totalCents, 2 * 159 + 549 + 299);
    assert.equal(by.ab.totalCents, 2 * 169 + 589 + 319);
    assert.equal(c.cheapestChainCode, 'lidl');
    assert.equal(c.savingsCents, by.ab.comparableCents - by.lidl.comparableCents);
    const milkLine = by.lidl.lines.find((l: { itemName: string }) => l.itemName === 'Γάλα');
    assert.equal(milkLine.status, 'EXACT');
    assert.match(milkLine.product.name, /Γάλα φρέσκο/, 'milk, not the milk chocolate');
  });

  it('a person outside the household cannot see the comparison', async () => {
    const owner = await registerUser(api);
    const stranger = await registerUser(api);
    const h = await api('POST', '/households', { token: owner.token, body: { name: 'Ιδιωτικό' } });
    const lists = await api('GET', `/households/${h.body.id}/lists`, { token: owner.token });
    const r = await api('GET', `/lists/${lists.body[0].id}/price-comparison`, { token: stranger.token });
    assert.ok([403, 404].includes(r.status), String(r.status));
  });

  it('the administrator uploads a price file from the admin panel; others get 404', async () => {
    const admin = await registerUser(api);
    await makeSuperAdmin(ctx, admin.userId);
    const setup = await api('POST', '/auth/2fa/setup', { token: admin.token });
    const enabled = await api('POST', '/auth/2fa/enable', { token: admin.token, body: { code: hotp(base32Decode(setup.body.secret), currentStep()) } });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    const token = enabled.body.accessToken as string;
    const upload = (t: string, csv: string) =>
      fetch(`${ctx.baseUrl}/api/v1/admin/price-import?source=dataforgreece&fileName=w52.csv`, {
        method: 'POST',
        headers: { 'content-type': 'text/csv', 'x-token-transport': 'body', authorization: `Bearer ${t}` },
        body: csv,
      });
    const r = await upload(token, 'product,chain,price\nΡύζι καρολίνα 1kg,Masoutis,1.89\n');
    assert.equal(r.status, 200, await r.clone().text());
    const body = (await r.json()) as { rows: number; quotes: number };
    assert.equal(body.rows, 1);
    assert.equal(body.quotes, 1);
    const status = await api('GET', '/admin/price-import', { token });
    assert.ok(status.body.chains >= 1);
    assert.equal(status.body.imports[0].fileName, 'w52.csv');
    const audit = await ctx.prisma.auditLog.findFirst({ where: { action: 'PRICES_IMPORTED' } });
    assert.ok(audit, 'the import is in the audit log');

    const bad = await upload(token, 'foo,bar\n1,2\n');
    assert.equal(bad.status, 400);
    assert.match(((await bad.json()) as { message: string }).message, /Could not find the column/);

    const user = await registerUser(api);
    assert.equal((await upload(user.token, 'product,chain,price\nx,y,1\n')).status, 404);
  });
});
