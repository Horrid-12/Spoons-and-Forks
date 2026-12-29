import type { NutritionValues } from '../../barcode';
import { gradeMatch, tagTokens, tokens } from '../textMatch';
import type { FoodIdentification, NutritionProvider, ResolveContext, SourceCandidate } from '../types';

const MAX_QUERY_LENGTH = 200;
const MAX_PAGE_SIZE = 8;

const COUNTRY_NAMES: Record<string, string> = {
  'united states': 'US', usa: 'US', india: 'IN', 'united kingdom': 'GB', canada: 'CA',
  australia: 'AU', 'united arab emirates': 'AE', singapore: 'SG',
};

export interface UsdaMeasure { disseminationText?: string; gramWeight?: number; rank?: number }
export interface UsdaNutrient { nutrientNumber?: string; nutrientName?: string; unitName?: string; value?: number }
export interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  marketCountry?: string;
  publishedDate?: string;
  foodMeasures?: UsdaMeasure[];
  foodNutrients?: UsdaNutrient[];
}

export interface UsdaSearchRequest {
  query: string;
  dataTypes: string[];
  pageSize: number;
}

/** Returns null when no authenticated Supabase session is available. */
export type UsdaProxyFetcher = (
  request: UsdaSearchRequest,
  signal: AbortSignal,
) => Promise<UsdaFood[] | null>;

export interface UsdaProviderOptions {
  /** Override the built-in authenticated Supabase proxy (used by tests). */
  proxy?: UsdaProxyFetcher | null;
}

export class UsdaProxyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterSeconds = 0,
  ) {
    super(message);
    this.name = 'UsdaProxyError';
  }
}

const NUTRIENT_KEYS: [string, keyof NutritionValues][] = [
  ['208', 'calories'], ['203', 'protein'], ['205', 'carbohydrates'], ['204', 'fat'],
  ['291', 'fiber'], ['269', 'sugars'], ['307', 'sodium'],
  ['320', 'vitaminA'], ['401', 'vitaminC'], ['328', 'vitaminD'], ['323', 'vitaminE'], ['430', 'vitaminK'],
  ['404', 'thiamin'], ['405', 'riboflavin'], ['406', 'niacin'], ['415', 'vitaminB6'],
  ['435', 'folate'], ['417', 'folate'], ['418', 'vitaminB12'],
  ['301', 'calcium'], ['303', 'iron'], ['304', 'magnesium'], ['305', 'phosphorus'], ['306', 'potassium'],
  ['309', 'zinc'], ['312', 'copper'], ['315', 'manganese'], ['317', 'selenium'],
];

function mapNutrients(food: UsdaFood): NutritionValues {
  const out: NutritionValues = {};
  for (const n of food.foodNutrients ?? []) {
    const key = NUTRIENT_KEYS.find(([num]) => num === n.nutrientNumber)?.[1];
    if (!key || out[key] !== undefined) continue;
    const value = typeof n.value === 'number' && Number.isFinite(n.value) && n.value >= 0 ? n.value : undefined;
    if (value === undefined) continue;
    if (n.nutrientNumber === '208' && n.unitName && n.unitName.toUpperCase() === 'KJ') out.calories = Math.round((value / 4.184) * 10) / 10;
    else out[key] = value;
  }
  return out;
}

function firstNutrientFood(food: UsdaFood): boolean {
  const v = mapNutrients(food);
  return v.calories !== undefined || v.protein !== undefined || v.carbohydrates !== undefined || v.fat !== undefined;
}

function servingFromFood(food: UsdaFood): { description?: string; grams?: number; ml?: number; pieces?: number; packGrams?: number } {
  const measures = (food.foodMeasures ?? []).filter(m => typeof m.gramWeight === 'number' && m.gramWeight > 0 && !/quantity not specified/i.test(m.disseminationText ?? ''));
  if (measures.length > 0) {
    const best = [...measures].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
    const description = best.disseminationText;
    const pieces = description && /^1\b/.test(description) ? 1 : undefined;
    return { description, grams: best.gramWeight, pieces };
  }
  if (typeof food.servingSize === 'number' && food.servingSize > 0) {
    const unit = (food.servingSizeUnit ?? '').toLowerCase();
    const description = food.householdServingFullText ?? `${food.servingSize} ${food.servingSizeUnit ?? ''}`.trim();
    if (unit.startsWith('ml')) return { description, ml: food.servingSize, pieces: /^1\b/.test(description) ? 1 : undefined };
    if (unit.startsWith('gr') || unit === 'g') return { description, grams: food.servingSize, pieces: /^1\b/.test(description) ? 1 : undefined };
  }
  return {};
}

function packGramsFromDescription(description: string): number | undefined {
  const m = description.match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i);
  if (!m) return undefined;
  const value = Number(m[1]);
  return m[2].toLowerCase() === 'kg' ? value * 1000 : value;
}

function normalizeQuery(raw: string): string {
  return raw.normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY_LENGTH);
}

/** Authenticated Supabase Edge Function proxy. No retries, especially on 429. */
async function defaultUsdaProxy(request: UsdaSearchRequest, signal: AbortSignal): Promise<UsdaFood[] | null> {
  try {
    const mod = await import('../../supabaseClient');
    const { data, error } = await mod.supabase.auth.getSession();
    if (error || !data.session?.access_token) return null;
    const response = await fetch(`${mod.supabaseUrl}/functions/v1/usda-search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${data.session.access_token}`,
        apikey: mod.supabaseAnonKey,
      },
      body: JSON.stringify({
        query: request.query,
        dataTypes: request.dataTypes,
        pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, request.pageSize)),
      }),
      signal,
    });
    if (response.status === 401 || response.status === 403) return null;
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new UsdaProxyError(
        'USDA shared lookup rate limited (HTTP 429)',
        429,
        Number.isFinite(retryAfter) ? retryAfter : 0,
      );
    }
    if (!response.ok) {
      throw new UsdaProxyError(`USDA shared lookup failed (HTTP ${response.status})`, response.status);
    }
    const body = await response.json() as { foods?: unknown };
    return Array.isArray(body.foods) ? body.foods as UsdaFood[] : [];
  } catch (error) {
    if (error instanceof UsdaProxyError) throw error;
    // No browser session or unavailable Supabase client: fall through to other providers.
    return null;
  }
}

export function createUsdaProvider(options: UsdaProviderOptions = {}): NutritionProvider {
  const proxy = options.proxy === undefined ? defaultUsdaProxy : options.proxy;
  return {
    id: 'usda',
    sourceType: 'government-db',
    supports: () => true,
    async lookup(id: FoodIdentification, signal: AbortSignal, ctx: ResolveContext): Promise<SourceCandidate[]> {
      const now = ctx.now ? ctx.now() : Date.now();
      const query = normalizeQuery(id.searchTerms[0] ?? id.foodName);
      if (!query) return [];
      const brandedFirst = id.category === 'packaged' || id.category === 'restaurant';
      const groups: string[][] = brandedFirst
        ? [['Branded'], ['Survey (FNDDS)', 'Foundation', 'SR Legacy']]
        : [['Survey (FNDDS)', 'Foundation', 'SR Legacy'], ['Branded']];

      const lookupGroup = async (dataTypes: string[]): Promise<UsdaFood[] | null> => {
        if (!proxy) return null;
        return proxy({ query, dataTypes, pageSize: MAX_PAGE_SIZE }, signal);
      };

      const foods: UsdaFood[] = [];
      for (const dataTypes of groups) {
        if (signal.aborted) break;
        let groupFoods: UsdaFood[] | null;
        try {
          groupFoods = await lookupGroup(dataTypes);
        } catch (error) {
          if (foods.length === 0) throw error;
          break;
        }
        if (groupFoods === null) {
          // Signed out: leave USDA to the fallback providers.
          return [];
        }
        foods.push(...groupFoods);
        // Branded hits are usually decisive; skip the second query when we already have strong matches.
        if (foods.some(f => gradeMatch(id, f.description ?? '', f.brandName) === 'exact')) break;
      }

      const seen = new Set<number>();
      const candidates: SourceCandidate[] = [];
      for (const food of foods) {
        if (!food.fdcId || seen.has(food.fdcId) || !food.description || !firstNutrientFood(food)) continue;
        seen.add(food.fdcId);
        const brand = food.brandName?.trim() || undefined;
        const serving = servingFromFood(food);
        const country = food.marketCountry ? COUNTRY_NAMES[food.marketCountry.toLowerCase()] : undefined;
        candidates.push({
          id: `usda:${food.fdcId}`,
          sourceName: 'USDA FoodData Central',
          sourceUrl: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${food.fdcId}/nutrients`,
          sourceType: 'government-db',
          retrievedAt: now,
          publishedAt: food.publishedDate,
          matchedFood: food.description,
          entity: brand ?? (food.brandOwner?.trim() || undefined),
          country,
          nutrition: mapNutrients(food),
          basis: '100g',
          serving: {
            ...serving,
            packGrams: packGramsFromDescription(food.description),
          },
          servingWeightGrams: serving.grams,
          exactness: gradeMatch(id, food.description, brand),
          variantTags: tagTokens(food.description),
          evidenceNote: `${food.dataType ?? 'USDA'} record${food.fdcId ? ` #${food.fdcId}` : ''} · per 100 g`,
        });
      }
      // Keep the best few so ranking is not diluted by low-coverage search hits.
      return candidates
        .filter(c => {
          if (!id.entity) return true;
          const entityTokens = tokens(id.entity);
          const hay = `${c.entity ?? ''} ${c.matchedFood}`.toLowerCase();
          return entityTokens.every(t => hay.includes(t)) || c.exactness !== 'generic';
        })
        .slice(0, 8);
    },
  };
}
