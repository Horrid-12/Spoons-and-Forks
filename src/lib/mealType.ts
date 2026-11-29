import type { MealType } from '../types';

export const MEAL_TYPES: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
];

export const mealTypeLabel = (type: MealType | null | undefined): string =>
  MEAL_TYPES.find(option => option.value === type)?.label ?? 'Snack';

/** A sensible default based on when the entry was logged. */
export const inferMealType = (timestamp: number): MealType => {
  const hour = new Date(timestamp).getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 15 && hour < 18) return 'snack';
  if (hour >= 18) return 'dinner';
  return 'snack';
};

export const normalizeMealType = (value: unknown, timestamp: number): MealType =>
  MEAL_TYPES.some(option => option.value === value) ? value as MealType : inferMealType(timestamp);
