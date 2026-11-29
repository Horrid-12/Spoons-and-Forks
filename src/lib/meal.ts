import type { FoodEntry, MealType } from '../types';
import type { ParsedFoodItem } from './ai';
import { inferMealType } from './mealType';

/**
 * Items parsed from one submitted prompt form a single meal: they keep the
 * exact same timestamp so they appear together in the journal, while each
 * food stays its own editable entry.
 */
export const createMealEntries = (
  items: ParsedFoodItem[],
  timestamp: number = Date.now(),
  mealType: MealType = inferMealType(timestamp),
): FoodEntry[] => items.map(item => ({
  id: crypto.randomUUID(),
  timestamp,
  description: item.description,
  calories: item.calories,
  protein: item.protein,
  carbs: item.carbs,
  fat: item.fat,
  mealType,
}));

/** Entries logged within this many minutes of one another count as one meal. */
export const MEAL_GAP_MINUTES = 30;

export interface MealGroup {
  key: string;
  timestamp: number;
  entries: FoodEntry[];
  totals: { calories: number; protein: number; carbs: number; fat: number };
}

/**
 * Group any entries — including ones logged before comma splitting existed —
 * into meals by time proximity. Items from one submitted prompt share a
 * timestamp, so they always land in the same group.
 */
export const groupEntriesByMeal = (
  entries: FoodEntry[],
  gapMinutes: number = MEAL_GAP_MINUTES,
): MealGroup[] => {
  const groups: MealGroup[] = [];
  const gapMs = gapMinutes * 60_000;

  for (const entry of [...entries].sort((a, b) => b.timestamp - a.timestamp)) {
    const last = groups[groups.length - 1];
    if (last && last.entries[0].mealType === entry.mealType && last.timestamp - entry.timestamp <= gapMs) {
      last.entries.push(entry);
      last.totals.calories += entry.calories;
      last.totals.protein += entry.protein;
      last.totals.carbs += entry.carbs;
      last.totals.fat += entry.fat;
    } else {
      groups.push({
        key: `${entry.timestamp}-${entry.mealType}`,
        timestamp: entry.timestamp,
        entries: [entry],
        totals: {
          calories: entry.calories,
          protein: entry.protein,
          carbs: entry.carbs,
          fat: entry.fat,
        },
      });
    }
  }

  return groups;
};
