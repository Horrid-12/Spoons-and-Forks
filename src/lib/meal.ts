import type { FoodEntry } from '../types';
import type { ParsedFoodItem } from './ai';

/**
 * Items parsed from one submitted prompt form a single meal: they keep the
 * exact same timestamp so they appear together in the journal, while each
 * food stays its own editable entry.
 */
export const createMealEntries = (
  items: ParsedFoodItem[],
  timestamp: number = Date.now(),
): FoodEntry[] => items.map(item => ({
  id: crypto.randomUUID(),
  timestamp,
  description: item.description,
  calories: item.calories,
  protein: item.protein,
  carbs: item.carbs,
  fat: item.fat,
}));
