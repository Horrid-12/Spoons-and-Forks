import { parseServingSizeGrams, type BarcodeProduct, type NutritionBasis, type NutritionValues } from './barcode';

const OFF_BASE = 'https://world.openfoodfacts.org';
const FIELDS = [
  'product_name', 'brands', 'image_front_url', 'quantity', 'serving_size',
  'serving_quantity', 'ingredients_text', 'categories_tags', 'countries_tags',
  'nutriscore_grade', 'nutriments',
].join(',');
const REQUEST_TIMEOUT_MS = 10_000;
/** Cached entries older than this are refreshed when online; still usable offline. */
export const CACHE_STALE_MS = 30 * 24 * 60 * 60 * 1000;

export type OffErrorKind = 'not_found' | 'network' | 'timeout' | 'rate_limited' | 'malformed';

export class OffLookupError extends Error {
  kind: OffErrorKind;
  constructor(kind: OffErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface ProductCache {
  get(barcode: string): Promise<BarcodeProduct | null>;
  put(product: BarcodeProduct): Promise<void>;
  cachedAt(barcode: string): Promise<number | null>;
}

type OffProduct = Record<string, unknown>;
type Nutriments = Record<string, unknown>;

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  // 0 is a real value when the key is present; absent/non-numeric stays undefined.
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/**
 * Open Food Facts stores every nutrient amount in grams per basis.
 * Convert to the display units used across the app (mg or µg).
 */
const OFF_MICRONUTRIENTS: Array<[keyof NutritionValues, string[], number]> = [
  ['vitaminA', ['vitamin-a'], 1e6],
  ['vitaminC', ['vitamin-c'], 1e3],
  ['vitaminD', ['vitamin-d'], 1e6],
  ['vitaminE', ['vitamin-e'], 1e3],
  ['vitaminK', ['vitamin-k'], 1e6],
  ['thiamin', ['vitamin-b1'], 1e3],
  ['riboflavin', ['vitamin-b2'], 1e3],
  ['niacin', ['vitamin-pp', 'vitamin-b3'], 1e3],
  ['vitaminB6', ['vitamin-b6'], 1e3],
  ['folate', ['vitamin-b9', 'folate'], 1e6],
  ['vitaminB12', ['vitamin-b12'], 1e6],
  ['calcium', ['calcium'], 1e3],
  ['iron', ['iron'], 1e3],
  ['magnesium', ['magnesium'], 1e3],
  ['phosphorus', ['phosphorus'], 1e3],
  ['potassium', ['potassium'], 1e3],
  ['sodium', ['sodium'], 1e3],
  ['zinc', ['zinc'], 1e3],
  ['copper', ['copper'], 1e3],
  ['manganese', ['manganese'], 1e3],
  ['selenium', ['selenium'], 1e3],
];

function pickNutriments(n: Nutriments, suffix: string): NutritionValues {
  const kcal =
    num(n[`energy-kcal_${suffix}`]) ??
    (() => { const kj = num(n[`energy_${suffix}`]); return kj === undefined ? undefined : Math.round((kj / 4.184) * 10) / 10; })();
  const out: NutritionValues = {
    calories: kcal,
    protein: num(n[`proteins_${suffix}`]),
    carbohydrates: num(n[`carbohydrates_${suffix}`]),
    fat: num(n[`fat_${suffix}`]),
    fiber: num(n[`fiber_${suffix}`]),
    sugars: num(n[`sugars_${suffix}`]),
  };
  for (const [key, names, factor] of OFF_MICRONUTRIENTS) {
    for (const name of names) {
      const raw = num(n[`${name}_${suffix}`]);
      if (raw === undefined) continue;
      out[key] = Math.round(raw * factor * 10000) / 10000;
      break;
    }
  }
  return out;
}

function brandOf(raw: OffProduct): string | undefined {
  const brands = raw.brands;
  if (Array.isArray(brands)) {
    const first = brands.find((b): b is string => typeof b === 'string' && b.trim().length > 0);
    return first?.replace(/^[a-z]{2,3}:/i, '').trim() || undefined;
  }
  return str(brands)?.split(',')[0]?.trim();
}

function hasAny(v: NutritionValues): boolean {
  return Object.values(v).some(x => x !== undefined);
}

/** Normalize one raw OFF product object. Pure — unit-tested without network. */
export function normalizeOffProduct(raw: OffProduct, barcode: string): BarcodeProduct {
  const nutriments = (raw.nutriments ?? {}) as Nutriments;
  const per100g = pickNutriments(nutriments, '100g');
  const per100ml = pickNutriments(nutriments, '100ml');
  const perServing = pickNutriments(nutriments, 'serving');

  let basis: NutritionBasis;
  let nutrition: NutritionValues;
  if (hasAny(per100g)) { basis = '100g'; nutrition = per100g; }
  else if (hasAny(per100ml)) { basis = '100ml'; nutrition = per100ml; }
  else { basis = 'serving'; nutrition = perServing; }

  const servingSize = str(raw.serving_size);
  const servingQty = num(raw.serving_quantity);
  const categories = Array.isArray(raw.categories_tags)
    ? (raw.categories_tags as unknown[]).filter((c): c is string => typeof c === 'string')
    : undefined;
  const countries = Array.isArray(raw.countries_tags)
    ? (raw.countries_tags as unknown[]).filter((c): c is string => typeof c === 'string')
    : undefined;

  return {
    barcode,
    name: str(raw.product_name) ?? 'Unknown product',
    brand: brandOf(raw),
    imageUrl: str(raw.image_front_url),
    quantity: str(raw.quantity),
    servingSize,
    servingSizeGrams: servingQty && servingQty > 0 ? servingQty : parseServingSizeGrams(servingSize),
    ingredients: str(raw.ingredients_text),
    categories: categories?.length ? categories : undefined,
    countries: countries?.length ? countries : undefined,
    nutriScore: str(raw.nutriscore_grade)?.toUpperCase(),
    nutrition,
    servingNutrition: basis !== 'serving' && hasAny(perServing) ? perServing : undefined,
    nutritionBasis: basis,
    source: 'openfoodfacts',
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    // Browsers forbid setting User-Agent; OFF asks app clients to send one.
    // Field selection keeps payloads small; responses are cached locally.
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (res.status === 429) throw new OffLookupError('rate_limited', 'Open Food Facts is rate limiting requests. Wait a moment and retry.');
    if (res.status === 404) throw new OffLookupError('not_found', 'Product not found in Open Food Facts.');
    if (!res.ok) throw new OffLookupError('network', `Open Food Facts request failed (HTTP ${res.status}).`);
    return await res.json();
  } catch (e) {
    if (e instanceof OffLookupError) throw e;
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new OffLookupError('timeout', 'Open Food Facts request timed out.');
    }
    throw new OffLookupError('network', 'Network unavailable — check your connection.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cache-first barcode lookup. Fresh cache wins; stale cache is refreshed
 * online but served when the network fails. Pass no cache for pure network.
 */
export async function lookupProductByBarcode(barcode: string, cache?: ProductCache): Promise<BarcodeProduct> {
  if (cache) {
    const cached = await cache.get(barcode);
    const at = cached ? await cache.cachedAt(barcode) : null;
    if (cached && at !== null && Date.now() - at < CACHE_STALE_MS) return cached;
    try {
      const fresh = await fetchProductByBarcode(barcode);
      await cache.put(fresh);
      return fresh;
    } catch (e) {
      if (cached) return cached; // offline: stale cache beats an error
      throw e;
    }
  }
  return fetchProductByBarcode(barcode);
}

export async function fetchProductByBarcode(barcode: string): Promise<BarcodeProduct> {
  const url = `${OFF_BASE}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}&lc=en`;
  const body = (await fetchJson(url)) as { status?: number; product?: OffProduct } | null;
  if (!body || typeof body !== 'object') throw new OffLookupError('malformed', 'Unexpected response from Open Food Facts.');
  if (body.status === 0 || !body.product) throw new OffLookupError('not_found', 'Product not found in Open Food Facts.');
  return normalizeOffProduct(body.product, barcode);
}

/** Name search for the not-found flow. Returns normalized candidates. */
export async function searchProductsByName(name: string): Promise<BarcodeProduct[]> {
  const q = encodeURIComponent(name.trim());
  // The legacy /api/v2/search and /cgi/search.pl endpoints ignore search_terms
  // or return 503 for unauthenticated clients; the Search-a-licious service
  // is the current public name-search API.
  const url = `https://search.openfoodfacts.org/search?q=${q}&page_size=10&fields=${FIELDS},code`;
  const body = (await fetchJson(url)) as { hits?: OffProduct[] } | null;
  if (!body || !Array.isArray(body.hits)) throw new OffLookupError('malformed', 'Unexpected response from Open Food Facts.');
  return body.hits
    .filter(p => typeof p.code === 'string' && p.code)
    .map(p => normalizeOffProduct(p, String(p.code)));
}
