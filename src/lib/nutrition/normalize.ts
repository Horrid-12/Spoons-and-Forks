import type { NutritionBasis, NutritionValues } from '../barcode';
import { round1, scaleNutrition } from '../nutritionCalc';
import type { PortionUnit, ResolvedNutrition, SourceCandidate, ValidationReport } from './types';

export interface ConsumedAmount {
  /** Quantity in source-basis units: grams, millilitres or servings. */
  amount?: number;
  grams?: number;
  note: string;
  issue?: string;
}

const VOLUME_ML: Partial<Record<PortionUnit, number>> = {
  cup: 240, tablespoon: 15, teaspoon: 5, glass: 250, can: 330,
};

const MASS_GRAMS: Partial<Record<PortionUnit, number>> = {
  gram: 1, kilogram: 1000,
};

const PIECE_WORDS = /\b(piece|pieces|pc|pcs|bar|cookie|biscuit|egg|roll|slice|sandwich|burger|wrap|cake|muffin|doughnut|donut|samosa|paratha|roti|idli|dosa|vada|pakora|nugget|stick|fillet|patty|sausage|wedge|cracker|wafer|candy|lozenge|mint|tablet|capsule)\b/i;

function namesUnit(description: string | undefined, unit: 'piece' | 'slice'): boolean {
  if (!description) return false;
  if (unit === 'slice' && /\bslices?\b/i.test(description)) return true;
  return PIECE_WORDS.test(description);
}

const VOLUME_UNITS = new Set<PortionUnit>(['millilitre', 'litre', 'cup', 'tablespoon', 'teaspoon', 'glass', 'can']);
const MASS_UNITS = new Set<PortionUnit>(['gram', 'kilogram']);
const COUNT_UNITS = new Set<PortionUnit>(['piece', 'slice', 'bowl', 'plate', 'pack', 'serving', 'unknown']);

export function volumeInMl(quantity: number, unit: PortionUnit): number | undefined {
  if (unit === 'millilitre') return quantity;
  if (unit === 'litre') return quantity * 1000;
  const factor = VOLUME_ML[unit];
  return factor === undefined ? undefined : quantity * factor;
}

export function massInGrams(quantity: number, unit: PortionUnit): number | undefined {
  const factor = MASS_GRAMS[unit];
  return factor === undefined ? undefined : quantity * factor;
}

/**
 * Convert what the user said into the source's basis. Returns no amount when
 * the conversion needs information the source did not publish (for example
 * grams from millilitres without a density, or a piece weight).
 */
export function consumedAmountFor(
  candidate: SourceCandidate,
  quantity: number,
  unit: PortionUnit,
): ConsumedAmount {
  const { serving, basis } = candidate;
  const gramsPerPiece = serving?.grams !== undefined && serving?.pieces
    ? serving.grams / serving.pieces
    : serving?.pieces === 1 ? serving?.grams : undefined;

  if (basis === 'serving') {
    if (MASS_UNITS.has(unit) && serving?.grams) {
      return { amount: quantity / serving.grams, grams: quantity, note: `${quantity} g ÷ ${serving.grams} g serving` };
    }
    if (unit === 'serving' || unit === 'bowl' || unit === 'plate' || unit === 'unknown' || unit === 'pack') {
      const amount = unit === 'pack' && serving?.packGrams && serving.grams
        ? serving.packGrams / serving.grams
        : quantity;
      return { amount, grams: serving?.grams !== undefined ? round1(amount * serving.grams) : undefined, note: `${amount} serving(s)` };
    }
    if (unit === 'piece' || unit === 'slice') {
      if (serving?.pieces) return { amount: quantity / serving.pieces, grams: gramsPerPiece !== undefined ? round1(quantity * gramsPerPiece) : undefined, note: `${quantity} piece(s)` };
      if (serving?.grams && namesUnit(serving.description, unit)) {
        return { amount: quantity, grams: round1(quantity * serving.grams), note: `${quantity} piece(s) × ${serving.grams} g` };
      }
      return { amount: undefined, note: `source serving "${serving?.description ?? 'not stated'}" does not publish a per-${unit} weight`, issue: 'piece_weight_unknown' };
    }
    return { amount: quantity, note: `${quantity} × serving`, issue: 'unit_not_mapped' };
  }

  const per100 = basis === '100g';
  const measured = per100 ? massInGrams(quantity, unit) : volumeInMl(quantity, unit);

  if (measured !== undefined) {
    return {
      amount: measured,
      grams: per100 ? measured : undefined,
      note: per100 ? `${round1(measured)} g` : `${round1(measured)} ml`,
    };
  }

  // A source-published household measure that names the same unit
  // ("1 cup = 246 g") justifies the conversion; no density is invented.
  const measureWeight = per100 ? serving?.grams : serving?.ml;
  if (measureWeight !== undefined && serving?.description && /^1\b/.test(serving.description.trim())) {
    const desc = serving.description.toLowerCase();
    const unitWords: Partial<Record<PortionUnit, string[]>> = {
      cup: ['cup'], tablespoon: ['tbsp', 'tablespoon'], teaspoon: ['tsp', 'teaspoon'],
      glass: ['glass'], can: ['can', 'bottle'], piece: ['piece', 'pc'], slice: ['slice'],
      bowl: ['bowl'], plate: ['plate'],
    };
    const words = unitWords[unit];
    if (words && words.some(w => desc.includes(w))) {
      const total = quantity * measureWeight;
      return {
        amount: total,
        grams: per100 ? round1(total) : undefined,
        note: `${quantity} × ${serving.description} (${measureWeight} ${per100 ? 'g' : 'ml'})`,
      };
    }
  }

  if (unit === 'pack' && serving?.packGrams !== undefined) {
    return {
      amount: serving.packGrams,
      grams: per100 ? serving.packGrams : undefined,
      note: `1 pack · ${serving.packGrams} ${per100 ? 'g' : 'ml'}`,
    };
  }

  if (unit === 'piece' || unit === 'slice') {
    if (gramsPerPiece !== undefined) {
      const grams = quantity * gramsPerPiece;
      return {
        amount: grams,
        grams: per100 ? round1(grams) : undefined,
        note: `${quantity} × ${round1(gramsPerPiece)} ${per100 ? 'g' : 'ml'} piece`,
      };
    }
    if (serving?.grams !== undefined && namesUnit(serving.description, unit)) {
      const grams = quantity * serving.grams;
      return {
        amount: grams,
        grams: per100 ? round1(grams) : undefined,
        note: `${quantity} × ${serving.description} (${serving.grams} g)`,
      };
    }
    return { amount: undefined, note: `source serving "${serving?.description ?? 'not stated'}" does not publish a per-${unit} weight`, issue: 'piece_weight_unknown' };
  }

  if (unit === 'bowl' || unit === 'plate' || unit === 'serving' || unit === 'unknown') {
    if (serving?.grams !== undefined) {
      // A source-published standard serving is evidence, not a silent guess.
      const grams = quantity * serving.grams;
      return {
        amount: grams,
        grams: per100 ? round1(grams) : undefined,
        note: `${quantity} × standard serving (${serving.grams} ${per100 ? 'g' : 'ml'})`,
      };
    }
    return { amount: undefined, note: 'serving weight not published', issue: 'serving_weight_unknown' };
  }

  if (per100 && VOLUME_UNITS.has(unit)) {
    return { amount: undefined, note: 'volume given but source is per 100 g; a density is required', issue: 'volume_to_mass_requires_density' };
  }
  if (!per100 && MASS_UNITS.has(unit)) {
    return { amount: undefined, note: 'mass given but source is per 100 ml; a density is required', issue: 'mass_to_volume_requires_density' };
  }
  return { amount: undefined, note: 'unit could not be matched to the source basis', issue: 'unit_not_mapped' };
}

export function describeServing(candidate: SourceCandidate, consumed: ConsumedAmount, quantity: number, unit: PortionUnit): string {
  const serving = candidate.serving;
  if (serving?.description) return `${consumed.note} · ${serving.description}`;
  if (candidate.basis === '100g') return `${consumed.note} (per 100 g values)`;
  if (candidate.basis === '100ml') return `${consumed.note} (per 100 ml values)`;
  return consumed.note;
}

export function buildResolved(
  candidate: SourceCandidate,
  quantity: number,
  unit: PortionUnit,
  validation: ValidationReport,
): ResolvedNutrition | null {
  const consumed = consumedAmountFor(candidate, quantity, unit);
  if (consumed.amount === undefined || consumed.amount <= 0) return null;
  const values = scaleNutrition(candidate.nutrition, candidate.basis, consumed.amount);
  const evidence = {
    sourceName: candidate.sourceName,
    sourceUrl: candidate.sourceUrl,
    sourceType: candidate.sourceType,
    retrievedAt: candidate.retrievedAt,
    publishedAt: candidate.publishedAt,
    matchedFood: candidate.matchedFood,
    servingDescription: candidate.serving?.description,
    servingBasis: candidate.basis,
    servingWeightGrams: candidate.servingWeightGrams,
    nutritionPerBasis: candidate.nutrition,
    resolutionMethod: candidate.inferred ? 'recipe-estimate' as const : 'published-source' as const,
    confidence: 'estimated' as const,
    exactness: candidate.exactness,
    inferred: !!candidate.inferred,
    aiAssisted: candidate.aiAssisted,
    notes: candidate.evidenceNote,
  };
  return {
    candidateId: candidate.id,
    foodName: candidate.matchedFood,
    entity: candidate.entity,
    quantity,
    unit,
    servingDescription: describeServing(candidate, consumed, quantity, unit),
    basis: candidate.basis,
    sourceValues: candidate.nutrition,
    consumedAmount: round1(consumed.amount),
    consumedGrams: consumed.grams,
    values,
    calories: Math.round(values.calories ?? 0),
    protein: Math.round(values.protein ?? 0),
    carbs: Math.round(values.carbohydrates ?? 0),
    fat: Math.round(values.fat ?? 0),
    evidence,
    validation,
  };
}

export function sumResolved(parts: ResolvedNutrition[]): { values: NutritionValues; calories: number; protein: number; carbs: number; fat: number } {
  const total: Required<NutritionValues> = {
    calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0, sugars: 0, sodium: 0,
  };
  for (const part of parts) {
    total.calories += part.values.calories ?? 0;
    total.protein += part.values.protein ?? 0;
    total.carbohydrates += part.values.carbohydrates ?? 0;
    total.fat += part.values.fat ?? 0;
    total.fiber += part.values.fiber ?? 0;
    total.sugars += part.values.sugars ?? 0;
    total.sodium += part.values.sodium ?? 0;
  }
  return {
    values: {
      calories: round1(total.calories), protein: round1(total.protein), carbohydrates: round1(total.carbohydrates),
      fat: round1(total.fat), fiber: round1(total.fiber), sugars: round1(total.sugars), sodium: round1(total.sodium),
    },
    calories: Math.round(total.calories),
    protein: Math.round(total.protein),
    carbs: Math.round(total.carbohydrates),
    fat: Math.round(total.fat),
  };
}

export function basisUnit(basis: NutritionBasis): string {
  return basis === '100g' ? 'g' : basis === '100ml' ? 'ml' : 'serving';
}
