import type { FoodEntry } from '../types';
import { parseFoodWithAI, splitMealItems, type ParsedFoodItem, type StoredAiSettings } from './ai';

export interface LegacySplit {
  removeId: string;
  add: FoodEntry[];
}

/** Scale estimates so splitting an old entry never changes its logged totals. */
const allocate = (total: number, values: number[]): number[] => {
  const sum = values.reduce((a, b) => a + b, 0);
  const out = sum > 0
    ? values.map(value => Math.round(value * total / sum))
    : values.map(() => Math.floor(total / values.length));
  out[0] += total - out.reduce((a, b) => a + b, 0);
  return out;
};

/**
 * Plan a one-time split of old entries whose description contains commas.
 * Each part is re-estimated with the AI, then scaled back to the original
 * entry's macros so historical totals stay the same. Failed items are left
 * untouched rather than silently losing data.
 */
export const planLegacySplits = async (
  entries: FoodEntry[],
  settings: StoredAiSettings,
): Promise<LegacySplit[]> => {
  const plans: LegacySplit[] = [];

  for (const entry of entries) {
    const segments = splitMealItems(entry.description);
    if (segments.length < 2) continue;

    try {
      const estimates = await Promise.all(segments.map(async segment => {
        const items = await parseFoodWithAI(segment, settings);
        return items[0] ?? null;
      }));
      if (estimates.some(item => item === null)) continue;

      const items = estimates as ParsedFoodItem[];
      const calories = allocate(entry.calories, items.map(i => i.calories));
      const protein = allocate(entry.protein, items.map(i => i.protein));
      const carbs = allocate(entry.carbs, items.map(i => i.carbs));
      const fat = allocate(entry.fat, items.map(i => i.fat));

      plans.push({
        removeId: entry.id,
        add: segments.map((description, index) => ({
          id: crypto.randomUUID(),
          timestamp: entry.timestamp,
          description,
          calories: calories[index],
          protein: protein[index],
          carbs: carbs[index],
          fat: fat[index],
          mealType: entry.mealType,
        })),
      });
    } catch (error) {
      console.warn('[meal-split] left an old entry unchanged:', entry.id, error);
    }
  }

  return plans;
};
