import { parseServingSizeGrams, type BarcodeProduct, type NutritionValues } from '../../barcode';
import { searchProductsByName } from '../../openfoodfacts';
import { brandMentionsFood, coverage, gradeMatch, tagTokens, tokens } from '../textMatch';
import { FLAVOR_WORDS } from '../identify';
import type { FoodIdentification, NutritionProvider, ResolveContext, SourceCandidate } from '../types';

const COUNTRY_TAGS: Record<string, string> = {
  'en:india': 'IN', 'en:united-states': 'US', 'en:usa': 'US', 'en:united-kingdom': 'GB',
  'en:canada': 'CA', 'en:australia': 'AU', 'en:united-arab-emirates': 'AE', 'en:singapore': 'SG',
};

function hasNutrition(v: NutritionValues): boolean {
  return v.calories !== undefined || v.protein !== undefined || v.carbohydrates !== undefined || v.fat !== undefined;
}

export function createOpenFoodFactsProvider(): NutritionProvider {
  return {
    id: 'openfoodfacts',
    sourceType: 'nutrition-db',
    supports: id => id.category !== 'homemade',
    async lookup(id: FoodIdentification, signal: AbortSignal, ctx: ResolveContext): Promise<SourceCandidate[]> {
      const now = ctx.now ? ctx.now() : Date.now();
      const flavors = tokens(id.foodName).filter(t => FLAVOR_WORDS.has(t));
      const terms = [...new Set([
        ...(id.entity ? [`${id.entity} ${id.foodName}`, ...flavors.map(f => `${id.entity} ${f}`)] : []),
        id.foodName,
      ])].slice(0, 4);
      const settled = await Promise.allSettled(terms.map(async term => {
        if (signal.aborted) return [];
        return searchProductsByName(term);
      }));
      const results: BarcodeProduct[] = [];
      let firstError: unknown;
      for (const result of settled) {
        if (result.status === 'fulfilled') results.push(...result.value);
        else firstError ??= result.reason;
      }
      if (settled.every(r => r.status === 'rejected')) throw firstError;
      const seen = new Set<string>();
      const candidates: SourceCandidate[] = [];
      for (const product of results) {
        if (!product || seen.has(product.barcode) || !hasNutrition(product.nutrition)) continue;
        seen.add(product.barcode);
        const haystack = `${product.brand ?? ''} ${product.name} ${(product.categories ?? []).slice(0, 5).join(' ')}`;
        const relevant = coverage(tokens(id.foodName), haystack) > 0
          || (!!id.entity && coverage(tokens(id.entity), haystack) > 0);
        if (!relevant) continue;
        // Packaged products are branded data. Never surface them for an
        // unbranded generic/homemade query unless the query names that brand.
        if (!id.entity && id.category !== 'packaged' && !brandMentionsFood(id.foodName, product.brand)) continue;
        const country = product.countries?.map(c => COUNTRY_TAGS[c.toLowerCase()]).find(Boolean);
        const packGrams = /^(?:.*\s)?[\d.,]+\s*(?:g|kg)\b/i.test(product.quantity ?? '')
          ? parseServingSizeGrams(product.quantity)
          : undefined;
        candidates.push({
          id: `off:${product.barcode}`,
          sourceName: 'Open Food Facts',
          sourceUrl: `https://world.openfoodfacts.org/product/${product.barcode}`,
          sourceType: 'nutrition-db',
          retrievedAt: now,
          matchedFood: product.brand ? `${product.brand} ${product.name}` : product.name,
          entity: product.brand,
          country,
          nutrition: product.nutrition,
          basis: product.nutritionBasis,
          serving: {
            description: product.servingSize,
            grams: product.servingSizeGrams,
            packGrams,
          },
          servingWeightGrams: product.servingSizeGrams,
          exactness: gradeMatch(id, product.name, product.brand),
          variantTags: tagTokens(product.name, product.categories?.slice(0, 5).join(' ') ?? ''),
          evidenceNote: 'Open Food Facts community-contributed label data (ODbL)',
        });
      }
      return candidates.slice(0, 8);
    },
  };
}
