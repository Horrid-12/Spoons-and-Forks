import type { NutritionValues } from '../../barcode';
import { gradeMatch, tagTokens, tokens } from '../textMatch';
import type { FoodIdentification, NutritionProvider, ResolveContext, SourceCandidate } from '../types';

const USDA_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const USDA_KEY_FALLBACK = 'DEMO_KEY';

const COUNTRY_NAMES: Record<string, string> = {
  'united states': 'US', usa: 'US', india: 'IN', 'united kingdom': 'GB', canada: 'CA',
  australia: 'AU', 'united arab emirates': 'AE', singapore: 'SG',
};

interface UsdaMeasure { disseminationText?: string; gramWeight?: number; rank?: number }
interface UsdaNutrient { nutrientNumber?: string; nutrientName?: string; unitName?: string; value?: number }
interface UsdaFood {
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

const NUTRIENT_KEYS: [string, keyof NutritionValues][] = [
  ['208', 'calories'], ['203', 'protein'], ['205', 'carbohydrates'], ['204', 'fat'],
  ['291', 'fiber'], ['269', 'sugars'], ['307', 'sodium'],
];

function mapNutrients(food: UsdaFood): NutritionValues {
  const out: NutritionValues = {};
  for (const n of food.foodNutrients ?? []) {
    const key = NUTRIENT_KEYS.find(([num]) => num === n.nutrientNumber)?.[1];
    if (!key) continue;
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

async function usdaFetch(params: URLSearchParams, signal: AbortSignal): Promise<UsdaFood[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${USDA_URL}?${params.toString()}`, { signal, headers: { Accept: 'application/json' } });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`USDA FoodData Central HTTP ${res.status}`);
        if (attempt < 2) { await new Promise(r => setTimeout(r, 350)); continue; }
        throw lastError;
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        // The USDA edge intermittently returns an nginx HTML 400; retry that,
        // but fail fast on real client errors.
        if (res.status === 400 && /<html|<title>\s*400/i.test(detail) && attempt < 2) {
          lastError = new Error('USDA FoodData Central HTTP 400');
          await new Promise(r => setTimeout(r, 350));
          continue;
        }
        const code = detail.match(/"code"\s*:\s*"([^"]+)"/)?.[1];
        throw new Error(`USDA FoodData Central HTTP ${res.status}${code ? ` (${code})` : ''}`);
      }
      const body = await res.json() as { foods?: UsdaFood[] };
      return Array.isArray(body.foods) ? body.foods : [];
    } catch (error) {
      lastError = error;
      if (signal.aborted) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('USDA FoodData Central lookup failed');
}

export function createUsdaProvider(apiKeyOverride?: string): NutritionProvider {
  return {
    id: 'usda',
    sourceType: 'government-db',
    supports: () => true,
    async lookup(id: FoodIdentification, signal: AbortSignal, ctx: ResolveContext): Promise<SourceCandidate[]> {
      const key = (apiKeyOverride ?? ctx.usdaApiKey ?? '').trim() || USDA_KEY_FALLBACK;
      const now = ctx.now ? ctx.now() : Date.now();
      const query = id.searchTerms[0] ?? id.foodName;
      const brandedFirst = id.category === 'packaged' || id.category === 'restaurant';
      const groups: string[][] = brandedFirst
        ? [['Branded'], ['Survey (FNDDS)', 'Foundation', 'SR Legacy']]
        : [['Survey (FNDDS)', 'Foundation', 'SR Legacy'], ['Branded']];

      const foods: UsdaFood[] = [];
      for (const dataTypes of groups) {
        const params = new URLSearchParams({ query, pageSize: '8', api_key: key });
        for (const d of dataTypes) params.append('dataType', d);
        if (signal.aborted) break;
        try {
          foods.push(...await usdaFetch(params, signal));
        } catch (error) {
          if (foods.length === 0) throw error;
          break;
        }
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
