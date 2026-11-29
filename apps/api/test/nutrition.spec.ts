import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { OffClient } from '../src/nutrition/off.client.js';
import { client, grantPlan, registerUser, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;
let calls: string[];
let mode: 'ok' | 'down';

const YOGHURT = '5201054017524';
const UNKNOWN = '4006381333931'; // valid check digit, unknown to the fake database
const PUBLISHED: Record<string, unknown> = {
  [YOGHURT]: {
    status: 1,
    product: {
      code: YOGHURT,
      product_name: 'Total 2% Greek strained yoghurt',
      product_name_el: 'Γιαούρτι στραγγιστό 2%',
      brands: 'Fage,Total',
      quantity: '500 g',
      image_front_small_url: 'https://images.openfoodfacts.org/images/products/520/105/401/7524/front_en.14.200.jpg',
      nutriscore_grade: 'a',
      nova_group: 1,
      allergens_tags: ['en:milk'],
      traces_tags: ['en:nuts', 'en:contains-naturally-occurring-sugars'],
      categories_tags: ['en:dairies', 'en:yogurts'],
      ingredients_text_el: 'Παστεριωμένο γάλα, κρέμα γάλακτος, καλλιέργεια γιαουρτιού.',
      last_modified_t: 1795281117,
      nutriments: { 'energy-kcal_100g': 70, 'energy-kj_100g': 293, fat_100g: 2, 'saturated-fat_100g': 1.3, carbohydrates_100g: 3, sugars_100g: 3, proteins_100g: 9.9, salt_100g: 0.1 },
    },
  },
};

before(async () => {
  ctx = await startTestApp();
  api = client(ctx.baseUrl);
  ctx.app.get(OffClient).fetcher = async (url) => {
    calls.push(url);
    if (mode === 'down') throw new Error('connect ETIMEDOUT');
    const code = /product\/(\d+)\.json/.exec(url)?.[1] ?? '';
    const body = PUBLISHED[code];
    return body ? { status: 200, json: async () => body } : { status: 404, json: async () => ({ status: 0 }) };
  };
});
after(() => ctx.close());
beforeEach(() => {
  calls = [];
  mode = 'ok';
});

async function household() {
  const owner = await registerUser(api, 'Μαρία');
  await grantPlan(ctx, owner.userId, 'FAMILY');
  const h = (await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } })).body;
  return { owner, householdId: h.id as string };
}

describe('barcode lookup (Open Food Facts)', () => {
  it('returns published data as-is, with source, and caches it', async () => {
    const f = await household();
    const r = await api('GET', `/households/${f.householdId}/products/lookup?code=${YOGHURT}`, { token: f.owner.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.found, true);
    assert.equal(r.body.source, 'OPEN_FOOD_FACTS');
    assert.equal(r.body.name, 'Γιαούρτι στραγγιστό 2%', 'Greek name preferred');
    assert.equal(r.body.brand, 'Fage');
    assert.equal(r.body.categoryCode, 'DAIRY');
    assert.equal(r.body.nutriScore, 'a');
    assert.deepEqual(r.body.nutrition, { energyKcal: 70, energyKj: 293, fat: 2, saturatedFat: 1.3, carbohydrates: 3, sugars: 3, fiber: null, proteins: 9.9, salt: 0.1 }, 'missing values stay null');
    assert.deepEqual([r.body.allergens, r.body.traces, r.body.allergenDataAvailable], [['milk'], ['nuts'], true]);
    assert.equal(r.body.watch, null, 'no allergen watch without consent');
    assert.ok(calls[0]!.includes(`/api/v2/product/${YOGHURT}.json`));

    const other = await household();
    await api('GET', `/households/${other.householdId}/products/lookup?code=${YOGHURT}`, { token: other.owner.token });
    assert.equal(calls.length, 1, 'second household is served from the cache');
  });

  it('rejects misread barcodes, remembers unknown ones, and says when the service is down', async () => {
    const f = await household();
    const bad = await api('GET', `/households/${f.householdId}/products/lookup?code=5201054017525`, { token: f.owner.token });
    assert.deepEqual([bad.status, bad.body.code], [400, 'INVALID_BARCODE']);
    assert.equal(calls.length, 0);

    const miss = await api('GET', `/households/${f.householdId}/products/lookup?code=${UNKNOWN}`, { token: f.owner.token });
    assert.deepEqual([miss.status, miss.body.found, miss.body.name, miss.body.nutrition], [200, false, null, null]);
    await api('GET', `/households/${f.householdId}/products/lookup?code=${UNKNOWN}`, { token: f.owner.token });
    assert.equal(calls.length, 1, 'unknown code not asked again right away');

    mode = 'down';
    const down = await api('GET', `/households/${f.householdId}/products/lookup?code=96385074`, { token: f.owner.token });
    assert.deepEqual([down.status, down.body.code], [503, 'LOOKUP_UNAVAILABLE']);
    const cached = await api('GET', `/households/${f.householdId}/products/lookup?code=${YOGHURT}`, { token: f.owner.token });
    assert.equal(cached.body.found, true, 'cached data still served while the service is down');
  });

  it('linking a barcode uses the household’s own name next time, and shows what is at home', async () => {
    const f = await household();
    const link = await api('POST', `/households/${f.householdId}/barcodes`, { token: f.owner.token, body: { code: YOGHURT, name: 'Γιαούρτι Φάγε' } });
    assert.equal(link.status, 201, JSON.stringify(link.body));
    assert.equal(link.body.name, 'Γιαούρτι Φάγε');
    assert.equal(link.body.source, 'OPEN_FOOD_FACTS', 'published data still attached');
    await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Γιαούρτι Φάγε', quantity: 2 } });
    const again = await api('GET', `/households/${f.householdId}/products/lookup?code=${YOGHURT}`, { token: f.owner.token });
    assert.deepEqual([again.body.household.name, again.body.household.inPantry], ['Γιαούρτι Φάγε', 2]);

    // A product Open Food Facts does not know can still be named by the household.
    const own = await api('POST', `/households/${f.householdId}/barcodes`, { token: f.owner.token, body: { code: UNKNOWN, name: 'Λάδι χωριού' } });
    assert.deepEqual([own.body.found, own.body.source, own.body.name, own.body.nutrition], [true, 'HOUSEHOLD', 'Λάδι χωριού', null]);
    const other = await household();
    const otherView = await api('GET', `/households/${other.householdId}/products/lookup?code=${UNKNOWN}`, { token: other.owner.token });
    assert.equal(otherView.body.found, false, 'household names are private to that household');
  });

  it('allergen watch needs explicit consent, flags matches, and withdrawing consent deletes it', async () => {
    const f = await household();
    const noConsent = await api('PUT', '/me/allergen-watch', { token: f.owner.token, body: { consent: false, allergens: ['milk'] } });
    assert.deepEqual([noConsent.status, noConsent.body.code], [400, 'CONSENT_REQUIRED']);
    const set = await api('PUT', '/me/allergen-watch', { token: f.owner.token, body: { consent: true, allergens: ['milk', 'nuts', 'gluten'] } });
    assert.equal(set.status, 200);
    assert.ok(set.body.consentAt);
    const r = await api('GET', `/households/${f.householdId}/products/lookup?code=${YOGHURT}`, { token: f.owner.token });
    assert.deepEqual(r.body.watch, { contains: ['milk'], mayContain: ['nuts'] });

    const withdraw = await api('PUT', '/me/allergen-watch', { token: f.owner.token, body: { consent: false, allergens: [] } });
    assert.deepEqual(withdraw.body, { allergens: [], consentAt: null });
    const pref = await ctx.prisma.userPreference.findUniqueOrThrow({ where: { userId: f.owner.userId } });
    assert.deepEqual(pref.allergies, [], 'deleted, not just hidden');
  });

  it('nutrition overview covers pantry items with published data and counts the rest', async () => {
    const f = await household();
    await api('PUT', '/me/allergen-watch', { token: f.owner.token, body: { consent: true, allergens: ['nuts'] } });
    await api('POST', `/households/${f.householdId}/barcodes`, { token: f.owner.token, body: { code: YOGHURT, name: 'Γιαούρτι' } });
    await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Γιαούρτι' } });
    await api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name: 'Ντομάτες' } });
    const o = await api('GET', `/households/${f.householdId}/nutrition`, { token: f.owner.token });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.equal(o.body.products.length, 1);
    assert.deepEqual([o.body.products[0].name, o.body.products[0].nutriScore, o.body.products[0].watchHits], ['Γιαούρτι', 'a', ['nuts']]);
    assert.equal(o.body.withoutData, 1);
    const outsider = await registerUser(api, 'Ξένος');
    assert.equal((await api('GET', `/households/${f.householdId}/nutrition`, { token: outsider.token })).status, 404);
  });
});
