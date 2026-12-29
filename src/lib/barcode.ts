export type NutritionBasis = '100g' | '100ml' | 'serving';
export type NutritionSource = 'openfoodfacts' | 'manual';

export interface NutritionValues {
  calories?: number;
  protein?: number;
  carbohydrates?: number;
  fat?: number;
  fiber?: number;
  sugars?: number;
  sodium?: number;
  vitaminA?: number;
  vitaminC?: number;
  vitaminD?: number;
  vitaminE?: number;
  vitaminK?: number;
  thiamin?: number;
  riboflavin?: number;
  niacin?: number;
  vitaminB6?: number;
  folate?: number;
  vitaminB12?: number;
  calcium?: number;
  iron?: number;
  magnesium?: number;
  phosphorus?: number;
  potassium?: number;
  zinc?: number;
  copper?: number;
  manganese?: number;
  selenium?: number;
}

export interface BarcodeProduct {
  barcode: string;
  name: string;
  brand?: string;
  imageUrl?: string;
  quantity?: string;
  servingSize?: string;
  /** Grams (or ml) in one serving, parsed from servingSize when numeric. */
  servingSizeGrams?: number;
  ingredients?: string;
  categories?: string[];
  countries?: string[];
  nutriScore?: string;
  /** Values for `nutritionBasis`. Undefined fields = unknown, not zero. */
  nutrition: NutritionValues;
  /** Per-serving values when the API provides them separately. */
  servingNutrition?: NutritionValues;
  nutritionBasis: NutritionBasis;
  source: NutritionSource;
}

export type BarcodeFormat = 'EAN13' | 'EAN8' | 'UPC_A' | 'UPC_E' | 'CODE128' | 'CODE39' | 'UNKNOWN';

function gtinCheckDigit(digits: string): number {
  // GTIN: from the rightmost digit (excluding check), alternate weights 3,1,3,1…
  let sum = 0;
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(digits[i]) * w;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidGtin(code: string): boolean {
  const d = code.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(d)) return false;
  if (d.length === 13 || d.length === 12 || d.length === 8) {
    return gtinCheckDigit(d.slice(0, -1)) === Number(d[d.length - 1]);
  }
  return false;
}

export function isValidUpcE(code: string): boolean {
  const d = code.replace(/[\s-]/g, '');
  if (!/^\d{8}$/.test(d) || d[0] !== '0') return false;
  // Expand UPC-E (N X1 X2 X3 X4 X5 X6 C) to UPC-A, then check the GTIN digit.
  const [n, x1, x2, x3, x4, x5, x6, check] = d;
  let expanded: string;
  if (x6 >= '5') expanded = `${n}${x1}${x2}${x3}${x4}${x5}0000${x6}${check}`;
  else if (x5 === '0') expanded = `${n}${x1}${x2}00${x3}${x4}0000${x6}${check}`;
  else if (x5 === '1') expanded = `${n}${x1}${x2}${x3}0${x4}0000${x6}${check}`;
  else expanded = `${n}${x1}${x2}${x3}${x4}0${x5}000${x6}${check}`;
  return expanded.length === 12 && isValidGtin(expanded);
}

export function detectBarcodeFormat(code: string): BarcodeFormat {
  const d = code.trim();
  if (/^\d{13}$/.test(d)) return 'EAN13';
  if (/^\d{12}$/.test(d)) return 'UPC_A';
  if (/^\d{8}$/.test(d)) return d[0] === '0' ? 'UPC_E' : 'EAN8';
  if (d.length >= 6 && /^[0-9A-Za-z\-.$/+% ]+$/.test(d)) return 'CODE128';
  return 'UNKNOWN';
}

/** Manual-entry validation: GTIN lengths need a valid check digit; Code128/39 pass as-is. */
export function validateManualBarcode(raw: string): { ok: true; barcode: string } | { ok: false; error: string } {
  const barcode = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!barcode) return { ok: false, error: 'Enter a barcode.' };
  const format = detectBarcodeFormat(barcode);
  if (format === 'EAN13' || format === 'EAN8' || format === 'UPC_A') {
    return isValidGtin(barcode)
      ? { ok: true, barcode }
      : { ok: false, error: 'Check digit does not match — retype the number under the bars.' };
  }
  if (format === 'UPC_E') {
    return isValidUpcE(barcode)
      ? { ok: true, barcode }
      : { ok: false, error: 'Check digit does not match — retype the number under the bars.' };
  }
  if (barcode.length < 6) return { ok: false, error: 'Barcode looks too short (minimum 6 characters).' };
  return { ok: true, barcode };
}

/** Parse "30 g", "250 ml", "1.5 oz" serving sizes to grams/ml; oz converts to g. */
export function parseServingSizeGrams(servingSize?: string): number | undefined {
  if (!servingSize) return undefined;
  const m = servingSize.trim().toLowerCase().match(/([\d.,]+)\s*(kg|g|ml|cl|l|oz)\b/);
  if (!m) return undefined;
  const value = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return undefined;
  switch (m[2]) {
    case 'kg': return value * 1000;
    case 'cl': return value * 10;
    case 'l': return value * 1000;
    case 'oz': return value * 28.3495;
    default: return value; // g, ml
  }
}
