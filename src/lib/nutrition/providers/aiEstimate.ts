import { parseFoodWithAI, normalizeAiSettings, type StoredAiSettings } from '../../ai';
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
      return [{
        id: `ai:${item.description}`,
        sourceName: `AI estimate (${settings.aiProvider === 'gemini' ? 'Gemini' : 'Groq'})`,
        sourceType: 'ai-estimate',
        retrievedAt: now,
        matchedFood: item.description,
        entity: id.entity,
        nutrition: {
          calories: item.calories,
          protein: item.protein,
          carbohydrates: item.carbs,
          fat: item.fat,
        },
        basis: 'serving',
        serving: { description: '1 typical serving (AI-assumed)' },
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
