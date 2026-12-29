import type { NutritionValues } from '../barcode';
import type { FoodEntry, MealType } from '../../types';
import { extractMicronutrients } from '../micronutrients';
import type { NutritionResolution, ResolvedNutrition } from './types';

export interface StoredEvidence {
  summary: {
    sourceName: string;
    sourceUrl?: string;
    sourceType: string;
    retrievedAt: number;
    publishedAt?: string;
    matchedFood: string;
    servingDescription?: string;
    servingBasis: string;
    servingWeightGrams?: number;
    nutritionPerBasis?: NutritionValues;
    finalValues?: NutritionValues;
    confidence: string;
    resolutionMethod: string;
    exactness: string;
    inferred: boolean;
    notes?: string;
  };
  components?: StoredEvidence['summary'][];
}

export function createResolvedEntry(
  resolution: NutritionResolution,
  resolved: ResolvedNutrition,
  description: string,
  mealType: MealType,
  timestamp: number = Date.now(),
): FoodEntry {
  const e = resolved.evidence;
  const stored: StoredEvidence = {
    summary: {
      sourceName: e.sourceName,
      sourceUrl: e.sourceUrl,
      sourceType: e.sourceType,
      retrievedAt: e.retrievedAt,
      publishedAt: e.publishedAt,
      matchedFood: e.matchedFood,
      servingDescription: e.servingDescription,
      servingBasis: e.servingBasis,
      servingWeightGrams: e.servingWeightGrams,
      nutritionPerBasis: e.nutritionPerBasis,
      finalValues: resolved.values,
      confidence: resolved.evidence.confidence,
      resolutionMethod: e.resolutionMethod,
      exactness: e.exactness,
      inferred: e.inferred,
      notes: e.notes,
    },
    components: resolution.componentResults
      ?.map(c => c.selected)
      .filter((x): x is ResolvedNutrition => !!x)
      .map(part => ({
        ...part.evidence,
        nutritionPerBasis: part.evidence.nutritionPerBasis,
        finalValues: part.values,
        confidence: part.evidence.confidence,
      })),
  };
  const micronutrients = extractMicronutrients(resolved.values);
  return {
    id: crypto.randomUUID(),
    timestamp,
    description,
    calories: resolved.calories,
    protein: resolved.protein,
    carbs: resolved.carbs,
    fat: resolved.fat,
    mealType,
    ...(Object.keys(micronutrients).length > 0 ? { micronutrients } : {}),
    nutritionBasis: resolved.basis,
    consumedAmount: resolved.consumedAmount,
    confidence: resolved.evidence.confidence,
    sourceName: resolved.evidence.sourceName || undefined,
    sourceUrl: resolved.evidence.sourceUrl || undefined,
    resolutionMethod: resolved.evidence.resolutionMethod,
    evidenceJson: JSON.stringify(stored),
  };
}

export function describeEntrySource(entry: FoodEntry): string {
  if (!entry.confidence && !entry.sourceName) return 'AI estimate';
  try {
    const parsed = entry.evidenceJson ? JSON.parse(entry.evidenceJson) as StoredEvidence : undefined;
    const s = parsed?.summary;
    if (s) {
      const bits = [s.sourceName, s.matchedFood, s.servingDescription, s.publishedAt ? `published ${s.publishedAt}` : '', s.sourceType].filter(Boolean);
      return bits.join(' · ');
    }
  } catch { /* ignore malformed legacy evidence */ }
  return [entry.sourceName, entry.resolutionMethod].filter(Boolean).join(' · ') || 'Source unavailable';
}
