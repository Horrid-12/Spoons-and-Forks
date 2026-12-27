import type { FoodIdentification, RankedCandidate, SourceCandidate, SourceType, Confidence } from './types';
import { brandMentionsFood } from './textMatch';
import { validateCandidate } from './validate';

const SOURCE_WEIGHT: Record<SourceType, number> = {
  official: 100,
  label: 95,
  'government-db': 90,
  'nutrition-db': 75,
  'third-party': 55,
  'recipe-estimate': 35,
  'ai-estimate': 10,
  personal: 100,
};

const CREDIBLE: Set<SourceType> = new Set(['official', 'label', 'government-db', 'nutrition-db']);
const STRONG_SOURCE: Set<SourceType> = new Set(['official', 'label', 'government-db', 'nutrition-db', 'third-party']);
const EXACTNESS_WEIGHT = { exact: 30, variant: 15, generic: 0 } as const;

const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function tokens(s: string): string[] {
  return normalize(s).split(' ').filter(t => t.length > 1);
}

function containsAll(haystack: string, needles: string[]): boolean {
  const words = new Set(tokens(haystack));
  return needles.every(n => words.has(n) || normalize(haystack).includes(normalize(n)));
}

export function entityMatches(id: FoodIdentification, candidate: SourceCandidate): boolean | undefined {
  if (!id.entity) return undefined;
  const haystack = `${candidate.entity ?? ''} ${candidate.matchedFood} ${candidate.sourceName}`;
  return containsAll(haystack, tokens(id.entity));
}

function withinTwoYears(publishedAt: string | undefined, now: number): boolean {
  if (!publishedAt) return false;
  const t = Date.parse(publishedAt);
  return Number.isFinite(t) && now - t < 3 * 365 * 24 * 60 * 60 * 1000;
}

export function scoreCandidate(
  id: FoodIdentification,
  candidate: SourceCandidate,
  now: number,
): RankedCandidate {
  const validation = validateCandidate(candidate);
  const reasons: string[] = [];
  let score = SOURCE_WEIGHT[candidate.sourceType] ?? 0;
  reasons.push(`source:${candidate.sourceType}(${SOURCE_WEIGHT[candidate.sourceType] ?? 0})`);

  score += EXACTNESS_WEIGHT[candidate.exactness];
  reasons.push(`exactness:${candidate.exactness}(${EXACTNESS_WEIGHT[candidate.exactness]})`);

  const matched = entityMatches(id, candidate);
  if (matched === true) { score += 20; reasons.push('entity-matches(+20)'); }
  if (matched === false) { score -= 30; reasons.push('entity-mismatch(-30)'); }
  if (!id.entity && candidate.entity && candidate.sourceType !== 'ai-estimate' && candidate.sourceType !== 'recipe-estimate') {
    score -= 12;
    reasons.push('branded-match-for-generic-query(-12)');
  }

  if (id.variants.length > 0) {
    const candidateText = `${candidate.matchedFood} ${(candidate.variantTags ?? []).join(' ')}`;
    const missing = id.variants.filter(v => !candidateText.toLowerCase().includes(v.toLowerCase()));
    if (missing.length === 0) { score += 8; reasons.push('variants-match(+8)'); }
    else { score -= 10 * missing.length; reasons.push(`variants-missing:${missing.join(',')}`); }
  }

  if (id.country && candidate.country) {
    if (id.country === candidate.country) { score += 8; reasons.push('country-match(+8)'); }
    else { score -= 25; reasons.push('country-mismatch(-25)'); }
  } else if (id.country && !candidate.country) {
    reasons.push('country-unknown(0)');
  }

  if (candidate.sourceUrl && candidate.sourceType !== 'ai-estimate') { score += 5; reasons.push('source-url(+5)'); }
  if (withinTwoYears(candidate.publishedAt, now)) { score += 4; reasons.push('recent(+4)'); }

  if (candidate.serving && (candidate.serving.grams !== undefined || candidate.serving.ml !== undefined || candidate.serving.description)) {
    score += 10; reasons.push('serving-known(+10)');
  }

  if (candidate.inferred) { score -= 15; reasons.push('inferred(-15)'); }

  for (const issue of validation.issues) {
    if (issue.severity === 'error') { score -= 60; reasons.push(`validation-error:${issue.code}(-60)`); }
    else if (issue.severity === 'warning') { score -= 12; reasons.push(`validation-warning:${issue.code}(-12)`); }
  }

  return { candidate, score: Math.max(0, score), reasons, validation };
}

export function rankCandidates(id: FoodIdentification, candidates: SourceCandidate[], now: number): RankedCandidate[] {
  const seen = new Set<string>();
  const unique = candidates.filter(c => {
    const key = `${c.id}|${c.sourceName}|${c.entity ?? ''}|${c.country ?? ''}|${c.matchedFood}|${c.basis}|${c.nutrition.calories ?? ''}|${c.nutrition.protein ?? ''}|${c.nutrition.carbohydrates ?? ''}|${c.nutrition.fat ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const relevant = unique.filter(c => {
    if (id.entity) return !c.entity || entityMatches(id, c) !== false;
    if (
      c.entity &&
      id.category !== 'packaged' &&
      c.sourceType !== 'ai-estimate' &&
      c.sourceType !== 'recipe-estimate' &&
      !brandMentionsFood(id.foodName, c.entity)
    ) return false;
    return true;
  });
  return relevant
    .map(c => scoreCandidate(id, c, now))
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id));
}

function servingKnown(id: FoodIdentification, candidate: SourceCandidate): boolean {
  if (candidate.basis === 'serving') return true;
  const s = candidate.serving;
  if (s && (s.grams !== undefined || s.ml !== undefined || s.packGrams !== undefined || (s.pieces !== undefined && s.grams !== undefined))) return true;
  if (candidate.basis === '100g' && (id.unit === 'gram' || id.unit === 'kilogram')) return true;
  if (candidate.basis === '100ml' && (id.unit === 'millilitre' || id.unit === 'litre')) return true;
  return false;
}

export function classifyConfidence(
  id: FoodIdentification,
  ranked: RankedCandidate[],
): { confidence: Confidence; requiresConfirmation: boolean; warnings: string[] } {
  const warnings: string[] = [];
  if (ranked.length === 0) return { confidence: 'ambiguous', requiresConfirmation: true, warnings: ['no nutrition source matched'] };
  const top = ranked[0];
  const c = top.candidate;

  for (const issue of top.validation.issues) {
    if (issue.severity !== 'info') warnings.push(issue.message);
  }

  const close = ranked.slice(1, 3).filter(r => {
    const calA = r.candidate.nutrition.calories;
    const calB = c.nutrition.calories;
    const different = calA !== undefined && calB !== undefined && Math.abs(calA - calB) > Math.max(15, Math.max(calA, calB) * 0.15);
    return different && top.score - r.score <= 12;
  });

  const exact = c.exactness === 'exact';
  const credible = CREDIBLE.has(c.sourceType);
  const published = !c.inferred;
  const known = servingKnown(id, c);
  const matched = entityMatches(id, c);
  const validationClean = !top.validation.issues.some(i => i.severity !== 'info');

  if (close.length > 0) {
    warnings.push('multiple plausible matches with materially different calories');
    return { confidence: 'ambiguous', requiresConfirmation: true, warnings };
  }

  if (
    credible && published && exact && known && validationClean && top.score >= 110 &&
    !c.aiAssisted &&
    (matched === undefined || matched === true)
  ) {
    return { confidence: 'verified', requiresConfirmation: false, warnings };
  }

  if (STRONG_SOURCE.has(c.sourceType) && published && exact && known && validationClean && top.score >= 60 && (!c.aiAssisted || credible)) {
    return { confidence: 'strong', requiresConfirmation: false, warnings };
  }

  // Branded/restaurant queries must not silently fall through to a generic dish.
  if (id.entity && c.exactness === 'generic') {
    warnings.push('source only matches the generic dish, not the named brand or restaurant');
    return { confidence: 'ambiguous', requiresConfirmation: true, warnings };
  }

  if (c.sourceType === 'ai-estimate' || c.sourceType === 'recipe-estimate' || c.inferred) {
    warnings.push(c.sourceType === 'ai-estimate' ? 'AI estimate — not published nutrition' : 'Ingredient-based estimate — not published nutrition');
    return { confidence: 'estimated', requiresConfirmation: true, warnings };
  }

  if (c.aiAssisted) {
    warnings.push('AI-researched match — confirm against the cited source before logging');
    return { confidence: 'estimated', requiresConfirmation: true, warnings };
  }

  if (!known) {
    warnings.push('serving weight is not published for this item');
    return { confidence: 'ambiguous', requiresConfirmation: true, warnings };
  }

  warnings.push('match is approximate — not an exact item match');
  return { confidence: 'estimated', requiresConfirmation: true, warnings };
}
