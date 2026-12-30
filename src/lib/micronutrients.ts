import type { NutritionValues } from './barcode';

export const MICRONUTRIENT_KEYS = [
  'vitaminA', 'vitaminC', 'vitaminD', 'vitaminE', 'vitaminK',
  'thiamin', 'riboflavin', 'niacin', 'vitaminB6', 'folate', 'vitaminB12',
  'calcium', 'iron', 'magnesium', 'phosphorus', 'potassium', 'sodium', 'zinc', 'copper', 'manganese', 'selenium',
] as const;

export type MicronutrientKey = typeof MICRONUTRIENT_KEYS[number];
export type MicronutrientGroup = 'vitamin' | 'mineral';
export type MicronutrientUnit = 'mg' | 'µg';
export type Micronutrients = Partial<Record<MicronutrientKey, number>>;

export interface MicronutrientDefinition {
  key: MicronutrientKey;
  label: string;
  unit: MicronutrientUnit;
  /** FDA Daily Value for adults and children 4+ years. */
  dailyValue: number;
  group: MicronutrientGroup;
}

export const MICRONUTRIENT_DEFINITIONS: readonly MicronutrientDefinition[] = [
  { key: 'vitaminA', label: 'Vitamin A', unit: 'µg', dailyValue: 900, group: 'vitamin' },
  { key: 'vitaminC', label: 'Vitamin C', unit: 'mg', dailyValue: 90, group: 'vitamin' },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'µg', dailyValue: 20, group: 'vitamin' },
  { key: 'vitaminE', label: 'Vitamin E', unit: 'mg', dailyValue: 15, group: 'vitamin' },
  { key: 'vitaminK', label: 'Vitamin K', unit: 'µg', dailyValue: 120, group: 'vitamin' },
  { key: 'thiamin', label: 'Thiamin (B1)', unit: 'mg', dailyValue: 1.2, group: 'vitamin' },
  { key: 'riboflavin', label: 'Riboflavin (B2)', unit: 'mg', dailyValue: 1.3, group: 'vitamin' },
  { key: 'niacin', label: 'Niacin (B3)', unit: 'mg', dailyValue: 16, group: 'vitamin' },
  { key: 'vitaminB6', label: 'Vitamin B6', unit: 'mg', dailyValue: 1.7, group: 'vitamin' },
  { key: 'folate', label: 'Folate (B9)', unit: 'µg', dailyValue: 400, group: 'vitamin' },
  { key: 'vitaminB12', label: 'Vitamin B12', unit: 'µg', dailyValue: 2.4, group: 'vitamin' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', dailyValue: 1300, group: 'mineral' },
  { key: 'iron', label: 'Iron', unit: 'mg', dailyValue: 18, group: 'mineral' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', dailyValue: 420, group: 'mineral' },
  { key: 'phosphorus', label: 'Phosphorus', unit: 'mg', dailyValue: 1250, group: 'mineral' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', dailyValue: 4700, group: 'mineral' },
  { key: 'sodium', label: 'Sodium', unit: 'mg', dailyValue: 2300, group: 'mineral' },
  { key: 'zinc', label: 'Zinc', unit: 'mg', dailyValue: 11, group: 'mineral' },
  { key: 'copper', label: 'Copper', unit: 'mg', dailyValue: 0.9, group: 'mineral' },
  { key: 'manganese', label: 'Manganese', unit: 'mg', dailyValue: 2.3, group: 'mineral' },
  { key: 'selenium', label: 'Selenium', unit: 'µg', dailyValue: 55, group: 'mineral' },
];

export const MICRONUTRIENT_BY_KEY: Record<MicronutrientKey, MicronutrientDefinition> =
  Object.fromEntries(MICRONUTRIENT_DEFINITIONS.map(d => [d.key, d])) as Record<MicronutrientKey, MicronutrientDefinition>;

export const DEFAULT_PINNED_MICRONUTRIENTS: MicronutrientKey[] = [
  'vitaminD',
  'vitaminB12',
  'iron',
  'sodium',
];

const VALID_MICRO_SET = new Set<string>(MICRONUTRIENT_KEYS);

export function normalizeMicronutrientTargets(raw: unknown): Partial<Record<MicronutrientKey, number>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const out: Partial<Record<MicronutrientKey, number>> = {};
  for (const key of MICRONUTRIENT_KEYS) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val < 1_000_000) {
      out[key] = Math.round(val * 1000) / 1000;
    }
  }
  return out;
}

export function normalizeMicronutrientKeyList(
  raw: unknown,
  fallback: readonly MicronutrientKey[] = [],
): MicronutrientKey[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<MicronutrientKey>();
  const out: MicronutrientKey[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_MICRO_SET.has(item)) {
      const key = item as MicronutrientKey;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  }
  return out;
}

export function effectiveDailyValue(
  key: MicronutrientKey,
  customTargets?: Partial<Record<MicronutrientKey, number>>,
): number {
  const custom = customTargets?.[key];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) return custom;
  return MICRONUTRIENT_BY_KEY[key].dailyValue;
}

/** Missing values stay absent; they are never turned into zero. */
export function extractMicronutrients(values: NutritionValues): Micronutrients {
  const out: Micronutrients = {};
  for (const key of MICRONUTRIENT_KEYS) {
    const value = values[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) out[key] = value;
  }
  return out;
}

export function normalizeMicronutrients(raw: unknown): Micronutrients | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const out: Micronutrients = {};
  for (const key of MICRONUTRIENT_KEYS) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface MicronutrientTotals {
  totals: Micronutrients;
  /** Number of entries that supplied a value for each nutrient. */
  coverage: Partial<Record<MicronutrientKey, number>>;
}

export function sumMicronutrients(entries: Array<{ micronutrients?: Micronutrients }>): MicronutrientTotals {
  const totals: Micronutrients = {};
  const coverage: Partial<Record<MicronutrientKey, number>> = {};
  for (const key of MICRONUTRIENT_KEYS) {
    let sum = 0;
    let count = 0;
    for (const entry of entries) {
      const value = entry.micronutrients?.[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        sum += value;
        count++;
      }
    }
    if (count > 0) {
      totals[key] = Math.round(sum * 100) / 100;
      coverage[key] = count;
    }
  }
  return { totals, coverage };
}

export function dailyValuePercent(
  key: MicronutrientKey,
  amount: number,
  customTargets?: Partial<Record<MicronutrientKey, number>>,
): number {
  const dv = effectiveDailyValue(key, customTargets);
  return dv > 0 ? Math.round((amount / dv) * 100) : 0;
}

export function formatMicronutrientAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '—';
  const abs = Math.abs(amount);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3;
  return amount.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
