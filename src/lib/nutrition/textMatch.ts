import type { Exactness, FoodIdentification } from './types';

export function normalizeText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function singularize(word: string): string {
  if (word.length > 3 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 3 && word.endsWith('es') && /(s|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

const SYNONYMS: Record<string, string> = { veg: 'vegetable', veggies: 'vegetable', nonveg: 'meat' };

/** Descriptors/filler words that do not change the identity of a dish. */
const FILLER_TOKENS = new Set([
  'raw', 'fresh', 'plain', 'whole', 'natural', 'organic', 'unprocessed', 'unsalted', 'salted',
  'no', 'added', 'fat', 'free', 'regular', 'original', 'classic', 'traditional', 'cooked',
  'boiled', 'poached', 'steamed', 'hard', 'large', 'medium', 'small', 'or', 'and', 'with',
  'without', 'in', 'style', 'cheese', 'pasteurized', 'homogenized', 'enriched', 'of', 'the',
]);

export function tokens(s: string): string[] {
  return normalizeText(s).split(' ').filter(t => t.length > 1).map(raw => {
    const word = singularize(raw);
    return SYNONYMS[word] ?? word;
  });
}

export function coveredTokens(needles: string[], haystack: string): number {
  const pool = new Set(tokens(haystack));
  let count = 0;
  for (const n of needles) if (tokens(n).some(t => pool.has(t))) count++;
  return count;
}

export function coverage(needles: string[], haystack: string): number {
  if (needles.length === 0) return 0;
  return coveredTokens(needles, haystack) / needles.length;
}

/** True when the queried food name itself names the brand. */
export function brandMentionsFood(foodName: string, brand?: string): boolean {
  const brandTokens = tokens(brand ?? '');
  if (brandTokens.length === 0) return false;
  const queryTokens = new Set(tokens(foodName));
  return brandTokens.every(t => queryTokens.has(t));
}

function extraMeaningfulTokens(needles: string[], haystack: string, allowed: string[] = []): number {
  const expected = new Set([...tokens(needles.join(' ')), ...tokens(allowed.join(' '))]);
  const pool = new Set(tokens(haystack));
  let extra = 0;
  for (const t of pool) {
    if (!expected.has(t) && !FILLER_TOKENS.has(t)) extra++;
  }
  return extra;
}

/** Deterministic match grade between identification and a source item name. */
export function gradeMatch(id: FoodIdentification, name: string, brand?: string): Exactness {
  const entityText = brand ? tokens(brand).join(' ') : '';
  const haystack = `${brand ?? ''} ${name}`;
  const itemTokens = tokens(id.foodName);
  const cov = coverage(itemTokens, haystack);
  const extras = extraMeaningfulTokens(itemTokens, haystack, entityText ? [entityText] : []);

  if (id.entity) {
    const entityCov = coverage(tokens(id.entity), haystack);
    if (entityCov < 1) return cov >= 0.5 ? 'variant' : 'generic';
    if (cov >= 1) return extras === 0 ? 'exact' : 'variant';
    return cov >= 0.5 ? 'variant' : 'generic';
  }

  if (cov >= 1) return extras === 0 ? 'exact' : 'variant';
  if (cov >= 0.5) return 'variant';
  return 'generic';
}

export function tagTokens(...parts: string[]): string[] {
  return [...new Set(parts.flatMap(p => tokens(p)))];
}
