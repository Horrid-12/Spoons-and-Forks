import type { NutritionBasis, NutritionValues } from '../barcode';
import type { SourceCandidate, ValidationIssue, ValidationReport } from './types';

const PRESENT = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

export function atwaterKcal(v: NutritionValues): number | undefined {
  if (!PRESENT(v.protein) && !PRESENT(v.carbohydrates) && !PRESENT(v.fat)) return undefined;
  return (v.protein ?? 0) * 4 + (v.carbohydrates ?? 0) * 4 + (v.fat ?? 0) * 9;
}

/**
 * Deterministic quality checks. Values are never rewritten: issues are
 * surfaced so ranking can penalize them and the UI can warn the user.
 */
export function validateNutrition(values: NutritionValues, basis: NutritionBasis, servingWeightGrams?: number): ValidationReport {
  const issues: ValidationIssue[] = [];
  const entries = Object.entries(values).filter(([, v]) => v !== undefined) as [string, number][];
  for (const [key, value] of entries) {
    if (value < 0) issues.push({ code: 'negative_value', severity: 'error', message: `${key} is negative` });
  }
  const macrosPresent = PRESENT(values.protein) || PRESENT(values.carbohydrates) || PRESENT(values.fat);
  if (!PRESENT(values.calories)) {
    if (macrosPresent) issues.push({ code: 'missing_calories', severity: 'warning', message: 'Source publishes macros but no calories' });
    else issues.push({ code: 'missing_calories', severity: 'error', message: 'No calorie value available' });
  }
  if (!macrosPresent) {
    issues.push({ code: 'missing_macros', severity: 'warning', message: 'Source does not publish protein, carbohydrate or fat' });
  }

  const atwater = atwaterKcal(values);
  if (PRESENT(values.calories) && atwater !== undefined && values.calories > 0) {
    const tolerance = Math.max(30, values.calories * 0.25);
    if (Math.abs(values.calories - atwater) > tolerance) {
      issues.push({
        code: 'energy_mismatch', severity: 'warning',
        message: `Published ${Math.round(values.calories)} kcal differs from macro estimate ${Math.round(atwater)} kcal`,
      });
    }
  }

  if (basis === '100g' && PRESENT(values.calories)) {
    if (values.calories > 900) {
      issues.push({ code: 'implausible_density', severity: 'warning', message: `${Math.round(values.calories)} kcal per 100 g exceeds the energy density of pure fat` });
    }
    if (servingWeightGrams !== undefined && servingWeightGrams <= 0) {
      issues.push({ code: 'missing_serving', severity: 'warning', message: 'Serving weight is not positive' });
    }
  }

  return {
    ok: !issues.some(i => i.severity === 'error'),
    issues,
    atwaterKcal: atwater !== undefined ? Math.round(atwater) : undefined,
  };
}

/** Cross-check a per-serving figure against the same product's per-100 g figure. */
export function validateServingPair(perServing: NutritionValues, per100g: NutritionValues, servingGrams?: number): ValidationReport {
  const report = validateNutrition(perServing, 'serving', servingGrams);
  if (!servingGrams || servingGrams <= 0) return report;
  for (const key of ['calories', 'protein', 'carbohydrates', 'fat'] as const) {
    const a = perServing[key];
    const b = per100g[key];
    if (!PRESENT(a) || !PRESENT(b)) continue;
    const expected = b * servingGrams / 100;
    if (expected > 0 && Math.abs(a - expected) > Math.max(5, expected * 0.2)) {
      report.issues.push({
        code: 'serving_basis_mismatch', severity: 'warning',
        message: `${key}: per serving ${a} does not match per 100 g × serving weight (${Math.round(expected)})`,
      });
    }
  }
  report.ok = !report.issues.some(i => i.severity === 'error');
  return report;
}

export function validateCandidate(candidate: SourceCandidate): ValidationReport {
  return validateNutrition(candidate.nutrition, candidate.basis, candidate.servingWeightGrams);
}
