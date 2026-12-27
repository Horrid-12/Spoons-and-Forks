import type { NutritionValues } from '../barcode';
import { cacheKey, expiresAtFor } from './cache';
import { identifyFood } from './identify';
import { buildResolved, consumedAmountFor, sumResolved } from './normalize';
import { classifyConfidence, rankCandidates } from './rank';
import { createAiEstimateProvider } from './providers/aiEstimate';
import { createOpenFoodFactsProvider } from './providers/openfoodfacts';
import { createUsdaProvider } from './providers/usda';
import { createWebResearchProvider } from './providers/webResearch';
import { validateNutrition } from './validate';
import { findPreferenceConflicts, hasActivePreferences, matchPersonalPreference } from '../preferences';
import type {
  Confidence, Evidence, FoodIdentification, NutritionProvider, NutritionResolution, ProviderStatus,
  RankedCandidate, ResolutionMethod, ResolvedNutrition, ResolveContext, SourceCandidate, SourceType,
} from './types';

const CONFIDENCE_RANK: Record<Confidence, number> = { ambiguous: 0, estimated: 1, strong: 2, verified: 3 };
const DEFAULT_TIMEOUT_MS = 15_000;

export function defaultProviders(ctx: ResolveContext): NutritionProvider[] {
  const providers: NutritionProvider[] = [
    createUsdaProvider(),
    createOpenFoodFactsProvider(),
    createWebResearchProvider(),
  ];
  return ctx.providers ? ctx.providers : providers;
}

function methodFor(sourceType: SourceType, inferred: boolean, aiAssisted = false): ResolutionMethod {
  if (sourceType === 'personal') return 'personal-preference';
  if (sourceType === 'ai-estimate') return 'ai-estimate';
  if (aiAssisted) return 'ai-assisted-research';
  if (sourceType === 'recipe-estimate' || inferred) return 'recipe-estimate';
  if (sourceType === 'government-db' || sourceType === 'nutrition-db') return 'database-match';
  return 'published-source';
}

function evidenceFrom(candidate: SourceCandidate, confidence: Confidence, method: ResolutionMethod): Evidence {
  return {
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
    resolutionMethod: method,
    confidence,
    exactness: candidate.exactness,
    inferred: !!candidate.inferred,
    aiAssisted: candidate.aiAssisted,
    notes: candidate.evidenceNote,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, controller: AbortController, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${label} timed out after ${ms} ms`));
    }, ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

async function runProviders(
  id: FoodIdentification,
  ctx: ResolveContext,
  providers: NutritionProvider[],
  now: () => number,
): Promise<{ candidates: SourceCandidate[]; status: ProviderStatus[] }> {
  const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const eligible = providers.filter(p => p.supports(id));
  const settled = await Promise.all(eligible.map(async provider => {
    const start = now();
    const controller = new AbortController();
    try {
      const found = await withTimeout(provider.lookup(id, controller.signal, ctx), timeoutMs, controller, provider.id);
      return {
        candidates: found,
        status: { provider: provider.id, ok: true, candidates: found.length, ms: now() - start } as ProviderStatus,
      };
    } catch (error) {
      return {
        candidates: [] as SourceCandidate[],
        status: {
          provider: provider.id, ok: false, candidates: 0,
          error: error instanceof Error ? error.message : String(error),
          ms: now() - start,
        } as ProviderStatus,
      };
    }
  }));
  return {
    candidates: settled.flatMap(s => s.candidates),
    status: settled.map(s => s.status),
  };
}

function combineMixed(id: FoodIdentification, components: NutritionResolution[], now: number, cached: boolean, lookupMs: number): NutritionResolution {
  const resolvedParts = components.map(c => c.selected).filter((x): x is ResolvedNutrition => !!x);
  const confidence = components.reduce<Confidence>(
    (worst, c) => CONFIDENCE_RANK[c.confidence] < CONFIDENCE_RANK[worst] ? c.confidence : worst,
    'verified',
  );
  const unresolved = components.some(c => c.unresolved || !c.selected);
  const requiresConfirmation = unresolved || components.some(c => c.requiresConfirmation) || confidence === 'ambiguous' || confidence === 'estimated';
  const warnings = components.flatMap(c => c.warnings.map(w => `${c.identification.foodName}: ${w}`));
  const evidence = components.flatMap(c => c.evidence);

  let selected: ResolvedNutrition | undefined;
  if (resolvedParts.length === components.length && resolvedParts.length > 0) {
    const total = sumResolved(resolvedParts);
    const summarySourceType: SourceType = resolvedParts.every(p => ['official', 'label', 'government-db', 'nutrition-db'].includes(p.evidence.sourceType))
      ? 'nutrition-db'
      : 'recipe-estimate';
    const summary: Evidence = {
      sourceName: `Combined from ${resolvedParts.length} resolved components`,
      sourceType: summarySourceType,
      retrievedAt: now,
      matchedFood: id.original,
      servingBasis: 'serving',
      nutritionPerBasis: total.values,
      resolutionMethod: 'mixed-components',
      confidence,
      exactness: confidence === 'verified' || confidence === 'strong' ? 'exact' : 'generic',
      inferred: resolvedParts.some(p => p.evidence.inferred),
      notes: resolvedParts.map(p => `${p.foodName}: ${p.servingDescription}`).join(' | '),
    };
    selected = {
      candidateId: 'mixed',
      foodName: id.foodName,
      entity: id.entity,
      quantity: id.quantity,
      unit: id.unit,
      servingDescription: resolvedParts.map(p => p.servingDescription).join(' + '),
      basis: 'serving',
      sourceValues: total.values,
      consumedAmount: 1,
      consumedGrams: resolvedParts.every(p => p.consumedGrams !== undefined)
        ? resolvedParts.reduce((sum, p) => sum + (p.consumedGrams ?? 0), 0)
        : undefined,
      values: total.values,
      calories: total.calories,
      protein: total.protein,
      carbs: total.carbs,
      fat: total.fat,
      evidence: summary,
      validation: validateNutrition(total.values, 'serving'),
    };
  }

  return {
    identification: id,
    selected,
    alternatives: [],
    evidence,
    confidence,
    method: 'mixed-components',
    warnings,
    requiresConfirmation,
    cached,
    lookupMs,
    componentResults: components,
    unresolved,
  };
}

function ttlSourceType(resolution: NutritionResolution): SourceType {
  if (resolution.confidence === 'estimated' && resolution.selected?.evidence.sourceType === 'ai-estimate') return 'ai-estimate';
  const top = resolution.selected?.evidence.sourceType ?? resolution.evidence[0]?.sourceType ?? 'third-party';
  if (resolution.method === 'ai-estimate') return 'ai-estimate';
  return top;
}

async function storeCache(ctx: ResolveContext, key: string, resolution: NutritionResolution, now: number): Promise<void> {
  if (!ctx.cache) return;
  if (!resolution.selected && resolution.evidence.length === 0) return;
  const sourceType = ttlSourceType(resolution);
  // Provider outages are transient; don't replay "unavailable" warnings from cache.
  const toStore: NutritionResolution = {
    ...resolution,
    cached: false,
    warnings: resolution.warnings.filter(w => !/^[\w -]+ unavailable: /i.test(w)),
  };
  await ctx.cache.put({
    key,
    resolution: toStore,
    sourceType,
    fetchedAt: now,
    expiresAt: expiresAtFor(sourceType, now),
  }).catch(() => {});
}

export async function resolveFood(input: string, ctx: ResolveContext = {}, depth = 0): Promise<NutritionResolution> {
  const clock = ctx.now ?? Date.now;
  const startMs = clock();
  const id = identifyFood(input, ctx.country);
  const key = cacheKey(id);
  const profile = ctx.preferences && !ctx.skipPersonal ? ctx.preferences : undefined;
  const personal = profile ? matchPersonalPreference(profile, id) : null;
  const personalConflictLabels = new Set(personal?.conflicts ?? []);
  const attachRestrictions = (resolution: NutritionResolution): NutritionResolution => {
    const labels = new Set([
      ...findPreferenceConflicts(profile, [id.original]),
      ...(personal?.conflicts ?? []),
      ...findPreferenceConflicts(profile, [
        ...(resolution.selected ? [resolution.selected.foodName] : []),
        ...resolution.evidence.map(e => e.matchedFood),
      ]),
    ]);
    if (labels.size === 0) return resolution;
    const notes = [...labels].map(label => personal && personalConflictLabels.has(label)
      ? `Your saved "${personal.definition.name}" definition may conflict with a restriction (${label}).`
      : `Conflicts with your saved restriction (${label}).`);
    return {
      ...resolution,
      warnings: [...new Set([...notes, ...resolution.warnings])],
      requiresConfirmation: true,
      restrictionConflicts: [...new Set([...(resolution.restrictionConflicts ?? []), ...notes])],
    };
  };

  // A personalized resolved result must not be replayed for another profile.
  if (ctx.cache && depth === 0 && !hasActivePreferences(profile)) {
    const hit = await ctx.cache.get(key).catch(() => null);
    if (hit && hit.expiresAt > startMs) {
      return attachRestrictions({ ...hit.resolution, cached: true, lookupMs: clock() - startMs });
    }
  }

  if (personal && personal.conflicts.length === 0 && depth < 2) {
    const components = await Promise.all(personal.queries.map(part =>
      resolveFood(part.query, { ...ctx, preferences: undefined, skipPersonal: true }, depth + 1)));
    const combined = combineMixed(id, components, clock(), false, clock() - startMs);
    // Missing saved quantities use a fallback serving, so never present the
    // combined result as verified/strong published nutrition.
    const resolution: NutritionResolution = personal.requiresConfirmation
      ? {
          ...combined,
          confidence: 'estimated',
          selected: combined.selected
            ? { ...combined.selected, evidence: { ...combined.selected.evidence, confidence: 'estimated' } }
            : undefined,
        }
      : combined;
    const definition = personal.definition;
    const definitionNotes = [
      definition.preparation ? `Preparation: ${definition.preparation}` : '',
      definition.servingDescription ? `Serving: ${definition.servingDescription}` : '',
      definition.notes ? `Notes: ${definition.notes}` : '',
    ].filter(Boolean).join(' | ');
    const withPersonalSource: NutritionResolution = {
      ...resolution,
      method: 'personal-preference',
      selected: resolution.selected
        ? {
            ...resolution.selected,
            servingDescription: definition.servingDescription || resolution.selected.servingDescription,
            evidence: {
              ...resolution.selected.evidence,
              sourceName: `Your saved preference: ${definition.name}`,
              sourceUrl: undefined,
              publishedAt: undefined,
              sourceType: 'personal',
              matchedFood: definition.name,
              servingDescription: definition.servingDescription || resolution.selected.evidence.servingDescription,
              resolutionMethod: 'personal-preference',
              exactness: personal.requiresConfirmation ? 'generic' : 'exact',
              notes: [definitionNotes, resolution.selected.evidence.notes].filter(Boolean).join(' | ') || undefined,
            },
          }
        : undefined,
    };
    return attachRestrictions({
      ...withPersonalSource,
      warnings: [...new Set([...personal.warnings, ...withPersonalSource.warnings])],
      requiresConfirmation: withPersonalSource.requiresConfirmation || personal.requiresConfirmation,
      personalized: { definitionId: definition.id, definitionName: definition.name },
    });
  }

  if (id.components && id.components.length > 1 && depth < 2) {
    const components = await Promise.all(id.components.map(part => resolveFood(part, { ...ctx }, depth + 1)));
    const resolution = attachRestrictions(combineMixed(id, components, clock(), false, clock() - startMs));
    if (depth === 0 && !hasActivePreferences(profile)) await storeCache(ctx, key, resolution, clock());
    return resolution;
  }

  const now = clock();
  const providers = defaultProviders(ctx);
  const { candidates, status } = await runProviders(id, ctx, providers, clock);

  let ranked = rankCandidates(id, candidates, now);
  let allStatus = status;

  // AI last resort / recipe-estimate alternative: when results are missing/weak
  // or when no ranked source can be converted to the requested portion unit.
  const hasConvertibleCandidate = ranked.some(r =>
    buildResolved(r.candidate, id.quantity, id.unit, r.validation) !== null
  );
  const needsEstimate =
    ranked.length === 0 ||
    !hasConvertibleCandidate ||
    (id.category === 'homemade' && ranked[0]?.candidate.exactness !== 'exact') ||
    (!!id.entity && ranked[0]?.candidate.exactness !== 'exact');

  if (needsEstimate && !ctx.disableAi) {
    const aiStart = clock();
    try {
      const aiProvider = createAiEstimateProvider();
      const aiCandidates = await aiProvider.lookup(id, new AbortController().signal, ctx);
      if (aiCandidates.length > 0) {
        ranked = rankCandidates(id, [...ranked.map(r => r.candidate), ...aiCandidates], now);
        allStatus = [...allStatus, { provider: 'ai-estimate', ok: true, candidates: aiCandidates.length, ms: clock() - aiStart }];
      }
    } catch (error) {
      allStatus = [...allStatus, {
        provider: 'ai-estimate', ok: false, candidates: 0,
        error: error instanceof Error ? error.message : String(error), ms: clock() - aiStart,
      }];
    }
  }

  if (ranked.length === 0) {
    const warnings = ['no nutrition source matched; enter values manually or configure an AI provider', ...allStatus.filter(s => !s.ok).map(s => `${s.provider}: ${s.error}`)];
    const resolution: NutritionResolution = {
      identification: id,
      alternatives: [],
      evidence: [],
      confidence: 'ambiguous',
      method: 'unresolved',
      warnings,
      requiresConfirmation: true,
      cached: false,
      lookupMs: clock() - startMs,
      providerStatus: allStatus,
      unresolved: true,
    };
    return attachRestrictions(resolution);
  }

  // If the highest-ranked source cannot be converted to the requested portion
  // (e.g. "2 pieces" against a per-cup serving), try the next ranked source
  // that can, instead of giving up while a usable candidate exists.
  let ordered = ranked;
  const skippedNotes: string[] = [];
  let topCandidate: ResolvedNutrition | null = null;
  let pickIndex = -1;
  for (let i = 0; i < ordered.length; i++) {
    const attempt = buildResolved(ordered[i].candidate, id.quantity, id.unit, ordered[i].validation);
    if (attempt) { topCandidate = attempt; pickIndex = i; break; }
    const probe = consumedAmountFor(ordered[i].candidate, id.quantity, id.unit);
    if (probe.note) skippedNotes.push(`${ordered[i].candidate.matchedFood}: ${probe.note}`);
  }
  if (pickIndex > 0) {
    ordered = [ordered[pickIndex], ...ordered.filter((_, i) => i !== pickIndex)];
  }
  const top = ordered[0];
  const classified = classifyConfidence(id, ordered);
  let confidence = classified.confidence;
  let requiresConfirmation = classified.requiresConfirmation;
  let method = methodFor(top.candidate.sourceType, !!top.candidate.inferred, !!top.candidate.aiAssisted);
  const warnings = [
    ...classified.warnings,
    ...allStatus.filter(s => !s.ok).map(s => `${s.provider} unavailable: ${s.error ?? 'unknown error'}`),
    ...skippedNotes,
  ];

  // Hard rule: AI estimates are never verified or strong.
  if (top.candidate.sourceType === 'ai-estimate') {
    confidence = 'estimated';
    requiresConfirmation = true;
    method = 'ai-estimate';
  }

  let selected: ResolvedNutrition | null = topCandidate;
  if (selected) {
    selected.evidence.confidence = confidence;
    selected.evidence.resolutionMethod = method;
  } else {
    const consumed = consumedAmountFor(top.candidate, id.quantity, id.unit);
    if (consumed.issue || consumed.note) warnings.push(consumed.note);
    confidence = 'ambiguous';
    requiresConfirmation = true;
  }

  if (confidence === 'ambiguous') requiresConfirmation = true;

  const alternatives: ResolvedNutrition[] = [];
  const evidence: Evidence[] = [];
  if (selected) evidence.push(selected.evidence);
  else evidence.push(evidenceFrom(top.candidate, confidence, method));

  ordered.forEach((r, index) => {
    if (index === 0) return;
    const resolved = buildResolved(r.candidate, id.quantity, id.unit, r.validation);
    if (!resolved) return;
    const altClass = r.candidate.sourceType === 'ai-estimate'
      ? { confidence: 'estimated' as Confidence }
      : classifyConfidence(id, [r]);
    resolved.evidence.confidence = altClass.confidence;
    resolved.evidence.resolutionMethod = methodFor(r.candidate.sourceType, !!r.candidate.inferred, !!r.candidate.aiAssisted);
    if (alternatives.length < 3) alternatives.push(resolved);
    if (evidence.length < 6) evidence.push(resolved.evidence);
  });

  const resolution: NutritionResolution = {
    identification: id,
    selected: selected ?? undefined,
    alternatives,
    evidence,
    confidence,
    method,
    warnings: [...new Set(warnings)],
    requiresConfirmation,
    cached: false,
    lookupMs: clock() - startMs,
    providerStatus: allStatus,
    unresolved: !selected && alternatives.length === 0,
  };

  const finalResolution = attachRestrictions(resolution);
  if (depth === 0 && !hasActivePreferences(profile)) await storeCache(ctx, key, finalResolution, now);
  return finalResolution;
}

/** Convert a resolution to a resolvable candidate list for the confirmation UI. */
export function resolutionChoices(resolution: NutritionResolution): ResolvedNutrition[] {
  return [
    ...(resolution.selected ? [resolution.selected] : []),
    ...resolution.alternatives,
  ];
}

function scaleValues(values: NutritionValues, factor: number): NutritionValues {
  return {
    calories: values.calories !== undefined ? Math.round(values.calories * factor * 10) / 10 : undefined,
    protein: values.protein !== undefined ? Math.round(values.protein * factor * 10) / 10 : undefined,
    carbohydrates: values.carbohydrates !== undefined ? Math.round(values.carbohydrates * factor * 10) / 10 : undefined,
    fat: values.fat !== undefined ? Math.round(values.fat * factor * 10) / 10 : undefined,
    fiber: values.fiber !== undefined ? Math.round(values.fiber * factor * 10) / 10 : undefined,
    sugars: values.sugars !== undefined ? Math.round(values.sugars * factor * 10) / 10 : undefined,
    sodium: values.sodium !== undefined ? Math.round(values.sodium * factor * 10) / 10 : undefined,
  };
}

/** Re-scale a resolved item when the user adjusts the quantity in the confirmation UI. */
export function rescaleResolved(resolved: ResolvedNutrition, newQuantity: number): ResolvedNutrition | null {
  if (!Number.isFinite(newQuantity) || newQuantity <= 0 || resolved.quantity <= 0) return null;
  const factor = newQuantity / resolved.quantity;
  const values = scaleValues(resolved.values, factor);
  return {
    ...resolved,
    quantity: newQuantity,
    consumedAmount: Math.round(resolved.consumedAmount * factor * 10) / 10,
    consumedGrams: resolved.consumedGrams !== undefined ? Math.round(resolved.consumedGrams * factor * 10) / 10 : undefined,
    values,
    calories: Math.round(values.calories ?? 0),
    protein: Math.round(values.protein ?? 0),
    carbs: Math.round(values.carbohydrates ?? 0),
    fat: Math.round(values.fat ?? 0),
  };
}
