import assert from 'node:assert/strict';
import { resolveFood } from '../src/lib/nutrition/resolve';
import { createMemoryCache } from '../src/lib/nutrition/cache';
import { coverage } from '../src/lib/nutrition/textMatch';
import type { NutritionProvider, NutritionResolution, ResolveContext, SourceCandidate, SourceType } from '../src/lib/nutrition/types';
import { EVAL_CASES, type EvalCase, type FixtureCandidate } from './fixtures/nutrition-cases';

const NOW = Date.UTC(2026, 5, 1);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function matchingEntries(c: EvalCase, query: string) {
  const q = norm(query);
  return c.sources.filter(s => q.includes(norm(s.match)) || norm(s.match).includes(q));
}

function toCandidate(c: EvalCase, key: string, index: number, f: FixtureCandidate): SourceCandidate {
  return {
    id: `${c.id}:${key}:${index}`,
    sourceName: f.sourceName,
    sourceUrl: f.sourceUrl,
    sourceType: f.sourceType,
    retrievedAt: NOW,
    publishedAt: f.publishedAt,
    matchedFood: f.matchedFood,
    entity: f.entity,
    country: f.country,
    nutrition: f.nutrition,
    basis: f.basis,
    serving: f.serving,
    servingWeightGrams: f.servingWeightGrams,
    exactness: f.exactness,
    variantTags: f.variantTags,
    inferred: f.inferred,
    evidenceNote: f.evidenceNote,
  };
}

function fixtureProviders(c: EvalCase): NutritionProvider[] {
  const primary: NutritionProvider = {
    id: 'fixture-primary',
    sourceType: 'government-db',
    supports: () => true,
    async lookup(id) {
      const entries = matchingEntries(c, id.original);
      if (entries.some(e => e.fail)) throw new Error('simulated research failure');
      return entries.flatMap(entry => entry.candidates
        .filter(f => f.sourceType !== 'ai-estimate')
        .map((f, i) => toCandidate(c, entry.match, i, f)));
    },
  };
  const aiFallback: NutritionProvider = {
    id: 'ai-fallback',
    sourceType: 'ai-estimate',
    supports: () => true,
    async lookup(id) {
      const entries = matchingEntries(c, id.original);
      return entries.flatMap(entry => entry.candidates
        .filter(f => f.sourceType === 'ai-estimate')
        .map((f, i) => toCandidate(c, entry.match, i, f)));
    },
  };
  return [primary, aiFallback];
}

const CREDIBLE: Set<SourceType> = new Set(['official', 'label', 'government-db', 'nutrition-db']);

interface Row {
  id: string;
  group: string;
  resolved: boolean;
  exactItem: boolean;
  credibleSource: boolean;
  servingOk: boolean | null;
  calorieError: number | null;
  macroErrors: number[];
  baselineError: number | null;
  requiresConfirmation: boolean;
  confidenceOk: boolean;
  confirmationOk: boolean;
  latencyMs: number;
  providerFailures: number;
  providerCalls: number;
}

const rows: Row[] = [];
const details: string[] = [];

for (const c of EVAL_CASES) {
  const ctx: ResolveContext = {
    now: () => NOW,
    timeoutMs: 300,
    providers: fixtureProviders(c),
    disableAi: true,
    cache: createMemoryCache(),
  };
  const t0 = performance.now();
  const res: NutritionResolution = await resolveFood(c.input, ctx);
  const latencyMs = performance.now() - t0;

  const sel = res.selected;
  const evidenceText = sel ? `${sel.evidence.matchedFood} ${sel.entity ?? ''} ${sel.evidence.sourceName}` : '';
  const itemCoverage = coverage(c.expectedItemTokens, evidenceText);
  const exactItem = !!sel && sel.evidence.exactness === 'exact' && itemCoverage >= 1;
  const sourceType = sel?.evidence.sourceType;
  const credibleSource = !!sourceType && CREDIBLE.has(sourceType);
  const servingOk = c.expectedServingGrams !== undefined && sel
    ? sel.consumedGrams !== undefined && Math.abs(sel.consumedGrams - c.expectedServingGrams) <= Math.max(1, c.expectedServingGrams * 0.02)
    : null;
  const unresolved = !sel;
  const calorieError = !unresolved ? Math.abs(sel!.calories - c.expectedCalories) : null;
  const baselineError = c.expectUnresolved ? null : Math.abs(c.genericBaselineCalories - c.expectedCalories);
  const macroErrors: number[] = [];
  if (sel && c.expectedMacros) {
    macroErrors.push(
      Math.abs(sel.protein - c.expectedMacros.protein),
      Math.abs(sel.carbs - c.expectedMacros.carbs),
      Math.abs(sel.fat - c.expectedMacros.fat),
    );
  }
  const statuses = res.providerStatus ?? [];
  const providerFailures = statuses.filter(s => !s.ok).length;
  const confidenceOk = res.confidence === c.expectedConfidence && res.unresolved === !!c.expectUnresolved;
  const confirmationOk = res.requiresConfirmation === c.expectConfirmation;

  rows.push({
    id: c.id, group: c.group, resolved: !unresolved, exactItem, credibleSource, servingOk,
    calorieError, macroErrors, baselineError, requiresConfirmation: res.requiresConfirmation,
    confidenceOk, confirmationOk, latencyMs, providerFailures, providerCalls: statuses.length,
  });
  const calLabel = sel ? `${sel.calories} kcal (expected ${c.expectedCalories})` : 'unresolved';
  details.push(`${confidenceOk && confirmationOk ? 'ok  ' : 'FAIL'} ${c.id} [${c.group}] → ${calLabel}, ${res.confidence}, confirm=${res.requiresConfirmation}, ${latencyMs.toFixed(1)} ms${sel ? `, src=${sel.evidence.sourceType}` : ''}${exactItem ? '' : ' [not-exact]'}`);
}

console.log(details.join('\n'));

const total = rows.length;
const resolvedRows = rows.filter(r => r.resolved);
const calRows = rows.filter(r => r.calorieError !== null);
const servingRows = rows.filter(r => r.servingOk !== null);
const macroValues = rows.flatMap(r => r.macroErrors);
const baselineRows = rows.filter(r => r.baselineError !== null && r.calorieError !== null);
const totalProviderCalls = rows.reduce((s, r) => s + r.providerCalls, 0);
const totalProviderFailures = rows.reduce((s, r) => s + r.providerFailures, 0);
const latencies = rows.map(r => r.latencyMs).sort((a, b) => a - b);

const exactEligible = EVAL_CASES.filter(c => !c.expectUnresolved && c.group !== 'homemade' && c.expectedSourceType !== 'recipe-estimate' && c.expectedSourceType !== 'ai-estimate');
const exactEligibleIds = new Set(exactEligible.map(c => c.id));
const exactRows = rows.filter(r => exactEligibleIds.has(r.id));
const falseExact = rows.filter(r => r.exactItem && (r.group === 'homemade' || r.group === 'failure'));

const metrics = {
  cases: total,
  resolvedRate: resolvedRows.length / total,
  exactItemMatchAccuracy: exactRows.length ? exactRows.filter(r => r.exactItem).length / exactRows.length : 0,
  falseExactMatches: falseExact.length,
  credibleSourceRate: resolvedRows.length ? resolvedRows.filter(r => r.credibleSource).length / resolvedRows.length : 0,
  servingSizeAccuracy: servingRows.length ? servingRows.filter(r => r.servingOk).length / servingRows.length : null,
  calorieMAE: calRows.reduce((s, r) => s + (r.calorieError ?? 0), 0) / calRows.length,
  baselineCalorieMAE: baselineRows.length ? baselineRows.reduce((s, r) => s + (r.baselineError ?? 0), 0) / baselineRows.length : null,
  macroMAE: macroValues.length ? macroValues.reduce((s, v) => s + v, 0) / macroValues.length : null,
  requiresCorrectionRate: rows.filter(r => r.requiresConfirmation).length / total,
  confidenceClassificationAccuracy: rows.filter(r => r.confidenceOk).length / total,
  confirmationPolicyAccuracy: rows.filter(r => r.confirmationOk).length / total,
  providerFailureRate: totalProviderCalls ? totalProviderFailures / totalProviderCalls : 0,
  providerFailures: totalProviderFailures,
  avgLatencyMsMock: latencies.reduce((s, v) => s + v, 0) / latencies.length,
  p95LatencyMsMock: latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))],
};

console.log('\n--- Evaluation summary (offline recorded fixtures) ---');
console.log(JSON.stringify(metrics, null, 2));

const failedConfidence = rows.filter(r => !r.confidenceOk || !r.confirmationOk);
assert.equal(failedConfidence.length, 0, `confidence/confirmation mismatches: ${failedConfidence.map(r => r.id).join(', ')}`);
assert.ok(metrics.exactItemMatchAccuracy >= 0.9, `exact item match accuracy too low: ${metrics.exactItemMatchAccuracy}`);
assert.equal(metrics.falseExactMatches, 0, 'estimates must not be classified as exact published matches');
assert.ok(metrics.credibleSourceRate >= 0.8, `credible source rate too low: ${metrics.credibleSourceRate}`);
assert.ok(metrics.servingSizeAccuracy !== null && metrics.servingSizeAccuracy >= 0.95, `serving accuracy too low: ${metrics.servingSizeAccuracy}`);
assert.ok(metrics.calorieMAE <= 2, `calorie MAE too high: ${metrics.calorieMAE}`);
assert.ok(metrics.macroMAE !== null && metrics.macroMAE <= 1, `macro MAE too high: ${metrics.macroMAE}`);
assert.ok(metrics.baselineCalorieMAE !== null && metrics.calorieMAE < metrics.baselineCalorieMAE, 'no improvement over generic-dish baseline');
assert.ok(rows.find(r => r.id === 'rolls-mania-veg-cheese-roll')?.resolved, 'Rolls Mania regression fixture must resolve');

console.log(`\n${total} eval cases passed`);
