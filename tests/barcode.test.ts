import assert from 'node:assert/strict';
import {
  isValidGtin, isValidUpcE, validateManualBarcode, parseServingSizeGrams, detectBarcodeFormat,
} from '../src/lib/barcode';
import { scaleNutrition, servingsForGrams, gramsForServings } from '../src/lib/nutritionCalc';
import {
  normalizeOffProduct, lookupProductByBarcode, searchProductsByName, OffLookupError,
  type ProductCache,
} from '../src/lib/openfoodfacts';
import type { BarcodeProduct } from '../src/lib/barcode';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log(`ok - ${name}`); });
}

// --- GTIN / format validation ---
await check('EAN-13 valid check digits', () => {
  assert.equal(isValidGtin('3017620422003'), true);
  assert.equal(isValidGtin('4006381333931'), true);
  assert.equal(isValidGtin('5901234123457'), true);
});
await check('EAN-13 bad check digit rejected', () => assert.equal(isValidGtin('3017620422004'), false));
await check('UPC-A valid', () => {
  assert.equal(isValidGtin('036000291452'), true);
  assert.equal(isValidGtin('036000291453'), false);
});
await check('EAN-8 valid', () => assert.equal(isValidGtin('12345670'), true));
await check('UPC-E hand-computed expansion', () => {
  // '0123456' expands to UPC-A payload 01234500006 (weighted sum 45) → check 5.
  assert.equal(isValidUpcE('01234565'), true);
  assert.equal(isValidUpcE('01234560'), false);
  assert.equal(isValidUpcE('11234565'), false); // must start with 0
});
await check('format detection', () => {
  assert.equal(detectBarcodeFormat('3017620422003'), 'EAN13');
  assert.equal(detectBarcodeFormat('036000291452'), 'UPC_A');
  assert.equal(detectBarcodeFormat('12345670'), 'EAN8');
  assert.equal(detectBarcodeFormat('01234565'), 'UPC_E');
  assert.equal(detectBarcodeFormat('ABC-12345'), 'CODE128');
});
await check('manual validation strips spaces, enforces check digit', () => {
  assert.deepEqual(validateManualBarcode('3017 6204 2200 3'), { ok: true, barcode: '3017620422003' });
  assert.equal(validateManualBarcode('3017620422004').ok, false);
  assert.equal(validateManualBarcode('').ok, false);
  assert.equal(validateManualBarcode('abc').ok, false);
});
await check('serving size parsing', () => {
  assert.equal(parseServingSizeGrams('30 g'), 30);
  assert.equal(parseServingSizeGrams('250 ml'), 250);
  assert.ok(Math.abs((parseServingSizeGrams('1.5 oz') ?? 0) - 42.52425) < 0.001);
  assert.equal(parseServingSizeGrams('nonsense'), undefined);
  assert.equal(parseServingSizeGrams(undefined), undefined);
});

// --- Nutrition scaling ---
await check('per-100g scaling (spec example)', () => {
  const v = scaleNutrition({ calories: 536, protein: 6, carbohydrates: 53, fat: 33 }, '100g', 30);
  assert.deepEqual(v, { calories: 160.8, protein: 1.8, carbohydrates: 15.9, fat: 9.9, fiber: undefined, sugars: undefined, sodium: undefined });
});
await check('per-100ml scaling does not touch serving semantics', () => {
  const v = scaleNutrition({ calories: 45 }, '100ml', 250);
  assert.equal(v.calories, 112.5);
});
await check('per-serving scaling', () => {
  const v = scaleNutrition({ calories: 190, protein: 8 }, 'serving', 2);
  assert.equal(v.calories, 380);
  assert.equal(v.protein, 16);
});
await check('missing nutrients stay undefined (not zero)', () => {
  const v = scaleNutrition({ calories: 100 }, '100g', 50);
  assert.equal(v.protein, undefined);
  assert.equal(v.vitaminC, undefined);
  assert.equal(v.calories, 50);
});
await check('micronutrients scale with the same serving math', () => {
  const v = scaleNutrition({ calories: 100, vitaminC: 20, calcium: 120 }, '100g', 50);
  assert.equal(v.vitaminC, 10);
  assert.equal(v.calcium, 60);
  assert.equal(v.vitaminD, undefined);
});
await check('negative amount throws', () => assert.throws(() => scaleNutrition({}, '100g', -1)));
await check('serving/gram conversions', () => {
  assert.equal(servingsForGrams(60, 30), 2);
  assert.equal(gramsForServings(1.5, 30), 45);
  assert.equal(servingsForGrams(60, undefined), undefined);
});

// --- Open Food Facts normalization ---
const rawFull = {
  product_name: 'Nutella', brands: 'Ferrero, Other', image_front_url: 'https://img.example/x.jpg',
  quantity: '400 g', serving_size: '15 g', serving_quantity: 15,
  ingredients_text: 'Sugar, palm oil', categories_tags: ['en:spreads'], countries_tags: ['en:france'],
  nutriscore_grade: 'e',
  nutriments: {
    'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9,
    sugars_100g: 56.3, sodium_100g: 0.042,
    'energy-kcal_serving': 81, proteins_serving: 0.9, carbohydrates_serving: 8.6, fat_serving: 4.6,
  },
};
await check('normalize per-100g product', () => {
  const p = normalizeOffProduct(rawFull, '3017620422003');
  assert.equal(p.name, 'Nutella');
  assert.equal(p.brand, 'Ferrero');
  assert.equal(p.nutritionBasis, '100g');
  assert.equal(p.nutrition.calories, 539);
  assert.equal(p.servingNutrition?.calories, 81);
  assert.equal(p.servingSizeGrams, 15);
  assert.equal(p.nutriScore, 'E');
  assert.equal(p.source, 'openfoodfacts');
});
await check('kJ-only energy converts to kcal', () => {
  const p = normalizeOffProduct({ product_name: 'X', nutriments: { energy_100g: 2243, proteins_100g: 5 } }, '1');
  assert.equal(p.nutrition.calories, 536.1);
  assert.equal(p.nutritionBasis, '100g');
});
await check('per-100ml beats serving when no 100g', () => {
  const p = normalizeOffProduct({ product_name: 'Juice', nutriments: { 'energy-kcal_100ml': 45, 'energy-kcal_serving': 113 } }, '1');
  assert.equal(p.nutritionBasis, '100ml');
  assert.equal(p.nutrition.calories, 45);
  assert.equal(p.servingNutrition?.calories, 113);
});
await check('serving-only product', () => {
  const p = normalizeOffProduct({ product_name: 'Bar', nutriments: { 'energy-kcal_serving': 190 } }, '1');
  assert.equal(p.nutritionBasis, 'serving');
  assert.equal(p.nutrition.calories, 190);
});
await check('no nutriments → all undefined, name fallback', () => {
  const p = normalizeOffProduct({}, '999');
  assert.equal(p.name, 'Unknown product');
  assert.equal(p.nutrition.calories, undefined);
});
await check('Open Food Facts nutriments convert from grams to mg/µg', () => {
  const p = normalizeOffProduct({
    product_name: 'Fortified drink',
    nutriments: {
      'energy-kcal_100g': 45, 'vitamin-c_100g': 0.06, 'vitamin-d_100g': 0.00001,
      calcium_100g: 0.12, iron_100g: 0.002, 'vitamin-b12_100g': 0.000002, sodium_100g: 0.042,
    },
  }, '1');
  assert.equal(p.nutrition.vitaminC, 60);
  assert.equal(p.nutrition.vitaminD, 10);
  assert.equal(p.nutrition.calcium, 120);
  assert.equal(p.nutrition.iron, 2);
  assert.equal(p.nutrition.vitaminB12, 2);
  assert.equal(p.nutrition.sodium, 42);
  assert.equal(p.nutrition.zinc, undefined);
});

// --- Lookup: cache + error mapping (fetch stubbed) ---
function fakeCache(seed?: BarcodeProduct, at = Date.now()): ProductCache & { store: Map<string, BarcodeProduct>; puts: string[] } {
  const store = new Map<string, BarcodeProduct>(seed ? [[seed.barcode, seed]] : []);
  const puts: string[] = [];
  return {
    store, puts,
    async get(b) { return store.get(b) ?? null; },
    async cachedAt(b) { return store.has(b) ? at : null; },
    async put(p) { puts.push(p.barcode); store.set(p.barcode, p); },
  };
}
const cachedProduct: BarcodeProduct = {
  barcode: '3017620422003', name: 'Cached Nutella', nutrition: { calories: 539 }, nutritionBasis: '100g', source: 'openfoodfacts',
};
const realFetch = globalThis.fetch;
function stubFetch(impl: (url: string) => { status: number; body: unknown }) {
  globalThis.fetch = (async (url: string) => {
    const { status, body } = impl(url);
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
  }) as typeof fetch;
}

await check('fresh cache hit makes no request', async () => {
  stubFetch(() => { throw new Error('must not be called'); });
  const c = fakeCache(cachedProduct);
  const p = await lookupProductByBarcode(cachedProduct.barcode, c);
  assert.equal(p.name, 'Cached Nutella');
  assert.deepEqual(c.puts, []);
});
await check('stale cache + network failure → cached served', async () => {
  stubFetch(() => { throw new TypeError('offline'); });
  const c = fakeCache(cachedProduct, Date.now() - 40 * 24 * 3600 * 1000);
  const p = await lookupProductByBarcode(cachedProduct.barcode, c);
  assert.equal(p.name, 'Cached Nutella');
});
await check('stale cache + fresh product → refreshed and stored', async () => {
  stubFetch(() => ({ status: 200, body: { status: 1, product: rawFull } }));
  const c = fakeCache(cachedProduct, Date.now() - 40 * 24 * 3600 * 1000);
  const p = await lookupProductByBarcode('3017620422003', c);
  assert.equal(p.nutrition.calories, 539);
  assert.deepEqual(c.puts, ['3017620422003']);
});
await check('status 0 → not_found', async () => {
  stubFetch(() => ({ status: 200, body: { status: 0, status_verbose: 'product not found' } }));
  await assert.rejects(lookupProductByBarcode('0000000000000'), (e: unknown) =>
    e instanceof OffLookupError && e.kind === 'not_found');
});
await check('HTTP 429 → rate_limited', async () => {
  stubFetch(() => ({ status: 429, body: {} }));
  await assert.rejects(lookupProductByBarcode('3017620422003'), (e: unknown) =>
    e instanceof OffLookupError && e.kind === 'rate_limited');
});
await check('network throw → network kind', async () => {
  stubFetch(() => { throw new TypeError('offline'); });
  await assert.rejects(lookupProductByBarcode('3017620422003'), (e: unknown) =>
    e instanceof OffLookupError && e.kind === 'network');
});
await check('name search drops code-less rows', async () => {
  stubFetch(() => ({ status: 200, body: { hits: [{ ...rawFull, code: '3017620422003' }, { product_name: 'No code' }] } }));
  const results = await searchProductsByName('nutella');
  assert.equal(results.length, 1);
  assert.equal(results[0].barcode, '3017620422003');
});
globalThis.fetch = realFetch;

console.log(`\n${passed} checks passed`);
