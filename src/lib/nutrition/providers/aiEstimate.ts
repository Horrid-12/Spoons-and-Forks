import { parseFoodWithAI, normalizeAiSettings, type StoredAiSettings } from '../../ai';
import type { NutritionValues } from '../../barcode';
import { MICRONUTRIENT_KEYS } from '../../micronutrients';
import type { FoodIdentification, NutritionProvider, ResolveContext, SourceCandidate } from '../types';

export function ctxToAiSettings(ctx: ResolveContext): StoredAiSettings {
  return normalizeAiSettings({
    aiProvider: ctx.aiProvider,
    groqApiKey: ctx.groqApiKey ?? '',
    groqModel: ctx.groqModel,
    geminiApiKey: ctx.geminiApiKey ?? '',
    geminiModel: ctx.geminiModel,
  });
}

/** Last-resort AI estimate. Always labelled estimated; never promoted to verified. */
export function createAiEstimateProvider(): NutritionProvider {
  return {
    id: 'ai-estimate',
    sourceType: 'ai-estimate',
    supports: () => true,
    async lookup(id: FoodIdentification, _signal: AbortSignal, ctx: ResolveContext): Promise<SourceCandidate[]> {
      const settings = ctxToAiSettings(ctx);
      if (!settings.groqApiKey.trim() && !settings.geminiApiKey.trim()) return [];
      const items = await parseFoodWithAI(id.original, settings);
      const item = items[0];
      if (!item) return [];
      const now = ctx.now ? ctx.now() : Date.now();
      // The model returns totals for the whole input; candidates store per-unit
      // values because the resolver applies the parsed quantity again.
      const units = id.quantity > 0 ? id.quantity : 1;
      const perUnit = (value: number) => Math.round((value / units) * 10) / 10;
      const nutrition: NutritionValues = {
        calories: perUnit(item.calories),
        protein: perUnit(item.protein),
        carbohydrates: perUnit(item.carbs),
        fat: perUnit(item.fat),
      };
      for (const key of MICRONUTRIENT_KEYS) {
        const value = item.micronutrients?.[key];
        if (value !== undefined) nutrition[key] = Math.round((value / units) * 10000) / 10000;
      }
      const unit = id.unit;
      return [{
        id: `ai:${item.description}`,
        sourceName: `AI estimate (${settings.aiProvider === 'gemini' ? 'Gemini' : 'Groq'})`,
        sourceType: 'ai-estimate',
        retrievedAt: now,
        matchedFood: id.foodName || item.description,
        entity: id.entity,
        nutrition,
        basis: 'serving',
        serving: {
          description: unit === 'unknown' ? '1 typical serving (AI-assumed)' : `1 ${unit} (AI-assumed)`,
          pieces: unit === 'piece' || unit === 'slice' ? 1 : undefined,
          grams: unit === 'gram' || unit === 'kilogram' ? 1 : undefined,
        },
        exactness: 'generic',
        inferred: true,
        evidenceNote: 'AI-generated estimate with no published source. Not verified nutrition data.',
      }];
    },
  };
}

/** Used by the confirmation UI when a user explicitly accepts an AI estimate. */
export async function estimateFoodWithAi(input: string, ctx: ResolveContext): Promise<SourceCandidate[]> {
  const provider = createAiEstimateProvider();
  const controller = new AbortController();
  return provider.lookup({ original: input, foodName: input, entitySource: 'none', category: 'generic', preparation: 'unknown', variants: [], quantity: 1, unit: 'unknown', quantityExplicit: false, searchTerms: [input], ambiguities: [] }, controller.signal, ctx);
}
