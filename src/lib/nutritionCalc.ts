import type { NutritionValues, NutritionBasis } from './barcode';
import { MICRONUTRIENT_KEYS } from './micronutrients';

/**
 * Scale source nutrition values to what was consumed.
 * - basis 100g/100ml: amount is grams (or ml) consumed → multiplier amount/100
 * - basis serving: amount is a count of servings → multiplier amount
 * Missing nutrients stay undefined; callers decide how to display/store them.
 * ml is never converted to grams.
 */
export function scaleNutrition(
  values: NutritionValues,
  basis: NutritionBasis,
  amount: number,
): NutritionValues {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Amount must be a non-negative number');
  }
  const multiplier = basis === 'serving' ? amount : amount / 100;
  const scale = (v?: number) => (v === undefined ? undefined : round1(v * multiplier));
  const scaled: NutritionValues = {
    calories: scale(values.calories),
    protein: scale(values.protein),
    carbohydrates: scale(values.carbohydrates),
    fat: scale(values.fat),
    fiber: scale(values.fiber),
    sugars: scale(values.sugars),
    sodium: scale(values.sodium),
  };
  for (const key of MICRONUTRIENT_KEYS) {
    if (key === 'sodium') continue;
    if (values[key] !== undefined) scaled[key] = scale(values[key]);
  }
  return scaled;
}

/** Grams/ml consumed for `servings` servings, when serving size is numeric. */
export function gramsForServings(servings: number, servingSizeGrams?: number): number | undefined {
  return servingSizeGrams === undefined ? undefined : round1(servings * servingSizeGrams);
}

/** Servings represented by `amountGrams`, when serving size is numeric. */
export function servingsForGrams(amountGrams: number, servingSizeGrams?: number): number | undefined {
  if (!servingSizeGrams) return undefined;
  return round2(amountGrams / servingSizeGrams);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Display helper: one decimal, trailing .0 dropped. */
export function formatNutrient(v?: number): string {
  if (v === undefined) return '—';
  return String(round1(v));
}
