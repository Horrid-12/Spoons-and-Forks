import assert from 'node:assert/strict';
import { rescaleResolved, resolveFood } from '../src/lib/nutrition/resolve';
import { createMemoryCache } from '../src/lib/nutrition/cache';
import type { NutritionProvider, ResolveContext, SourceCandidate } from '../src/lib/nutrition/types';
import {
  DEFAULT_FOOD_PROFILE, normalizeFoodProfile, recordCorrection, saveUsualPreparation,
  selectOwnedFoodProfile, shouldOfferUsualSuggestion, type PersonalFoodProfile,
} from '../src/lib/preferences';
import { mergeRemoteSettings, toSyncPayload } from '../src/lib/settingsSync';
import { DEFAULT_SETTINGS } from '../src/lib/defaults';
import type { Settings } from '../src/types';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log(`ok - ${name}`); });
}

const NOW = Date.UTC(2026, 6, 1);
const profile = (over: Partial<PersonalFoodProfile> = {}): PersonalFoodProfile => ({
  ...DEFAULT_FOOD_PROFILE,
  updatedAt: 1,
  ...over,
});

const per100 = (name: string, calories: number, basis: '100g' | '100ml' = '100g'): SourceCandidate => ({
  id: name,
  sourceName: `${name} reference`,
  sourceType: 'government-db',
  retrievedAt: NOW,
  matchedFood: name,
  nutrition: { calories, protein: 1, carbohydrates: 1, fat: 0 },
  basis,
  serving: basis === '100g' ? { description: '100 g', grams: 100 } : { description: '100 ml', ml: 100 },
  exactness: 'exact',
});

const lookupProvider = (fn: (name: string) => SourceCandidate[]): NutritionProvider => ({
  id: 'fixture',
  sourceType: 'government-db',
  supports: () => true,
  async lookup(id) { return fn(id.foodName); },
});

const ctxFor = (foodProfile: PersonalFoodProfile, providers: NutritionProvider[]): ResolveContext => ({
  now: () => NOW,
  disableAi: true,
  timeoutMs: 50,
  preferences: foodProfile,
  providers,
});

await check('preferences: custom salad definition resolves its ingredients', async () => {
  const salad = profile({
    definitions: [{
      id: 'salad', name: 'Salad', aliases: [], preparation: '', servingDescription: '1 bowl',
      notes: '', updatedAt: 1,
      ingredients: [
        { id: '1', name: 'Bell peppers', quantity: 50, unit: 'g' },
        { id: '2', name: 'Onion', quantity: 30, unit: 'g' },
        { id: '3', name: 'Cucumber', quantity: 50, unit: 'g' },
        { id: '4', name: 'Lettuce', quantity: 50, unit: 'g' },
      ],
    }],
  });
  const provider = lookupProvider(name => [per100(name, 30)]);
  const r = await resolveFood('Salad', ctxFor(salad, [provider]));
  assert.equal(r.personalized?.definitionName, 'Salad');
  assert.equal(r.componentResults?.length, 4);
  assert.equal(r.selected?.calories, 54);
  assert.ok(r.evidence.length >= 4);
  assert.ok(r.warnings.some(w => w.includes('Using your saved Salad')));
  assert.equal(r.method, 'personal-preference');
  assert.equal(r.selected?.evidence.sourceType, 'personal');
  assert.equal(r.selected?.evidence.sourceName, 'Your saved preference: Salad');
});

await check('preferences: coffee default resolves to latte with milk', async () => {
  const coffee = profile({
    definitions: [{
      id: 'coffee', name: 'Coffee', aliases: [], preparation: 'Latte', servingDescription: '1 cup',
      notes: '', updatedAt: 1,
      ingredients: [
        { id: 'm', name: 'Milk', quantity: 200, unit: 'ml' },
        { id: 'e', name: 'Espresso', quantity: 30, unit: 'ml' },
      ],
    }],
  });
  const provider = lookupProvider(name => {
    if (name === 'Milk') return [per100('Milk', 60, '100ml')];
    if (name === 'Espresso') return [per100('Espresso', 2, '100ml')];
    return [per100(name, 999, '100ml')];
  });
  const r = await resolveFood('Coffee', ctxFor(coffee, [provider]));
  assert.equal(r.personalized?.definitionId, 'coffee');
  assert.equal(r.componentResults?.[0].identification.foodName, 'Milk');
  assert.equal(r.componentResults?.[1].identification.foodName, 'Espresso');
  assert.equal(r.selected?.calories, 121);
  assert.equal(r.method, 'personal-preference');
  assert.equal(r.selected?.evidence.sourceType, 'personal');
  assert.equal(r.selected?.evidence.resolutionMethod, 'personal-preference');
  assert.match(r.selected?.evidence.sourceName ?? '', /Your saved preference: Coffee/);
});

await check('preferences: saved definition is the source for a named preference like Filter Coffee', async () => {
  const filterCoffee = profile({
    definitions: [{
      id: 'filter-coffee', name: 'Filter Coffee', aliases: ['Coffee', 'Kafi'], preparation: 'Latte',
      servingDescription: '1 cup', notes: 'Less Sugar', updatedAt: 1, ingredients: [],
    }],
  });
  const provider = lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 60, protein: 3, carbohydrates: 5, fat: 3 },
    basis: 'serving', serving: { description: '1 cup', ml: 240 }, exactness: 'exact',
  }]);
  const r = await resolveFood('Filter Coffee', ctxFor(filterCoffee, [provider]));
  assert.equal(r.identification.entity, 'Filter');
  assert.equal(r.personalized?.definitionName, 'Filter Coffee');
  assert.equal(r.method, 'personal-preference');
  assert.equal(r.selected?.evidence.sourceType, 'personal');
  assert.equal(r.selected?.evidence.sourceName, 'Your saved preference: Filter Coffee');
  assert.equal(r.selected?.evidence.resolutionMethod, 'personal-preference');
  assert.equal(r.componentResults?.[0].identification.foodName, 'Latte');
  assert.match(r.selected?.evidence.notes ?? '', /Less Sugar/);

  // A brand/entity qualifier must not silently use the generic Coffee alias.
  const branded = await resolveFood("McDonald's Coffee", ctxFor(filterCoffee, [provider]));
  assert.equal(branded.personalized, undefined);
});

await check('preferences: fallback preparation scales with the requested amount', async () => {
  const filterCoffee = profile({
    definitions: [{
      id: 'filter-coffee', name: 'Filter Coffee', aliases: ['Coffee'], preparation: 'Latte',
      servingDescription: '1 cup', notes: '', updatedAt: 1, ingredients: [],
    }],
  });
  const provider = lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 120, protein: 6, carbohydrates: 12, fat: 4 },
    basis: 'serving', serving: { description: '1 cup', ml: 240 }, exactness: 'exact',
  }]);
  const half = await resolveFood('0.5 cup Filter Coffee', ctxFor(filterCoffee, [provider]));
  assert.equal(half.selected?.quantity, 0.5);
  assert.equal(half.selected?.calories, 60);
  assert.equal(half.selected?.protein, 3);
  assert.equal(rescaleResolved(half.selected!, 1)?.calories, 120);

  const doubled = await resolveFood('2 Coffee', ctxFor(filterCoffee, [provider]));
  assert.equal(doubled.selected?.quantity, 2);
  assert.equal(doubled.selected?.calories, 240);
});

await check('preferences: recipe component lookups reuse the shared cache', async () => {
  const filterCoffee = profile({
    definitions: [{
      id: 'filter-coffee', name: 'Filter Coffee', aliases: ['Coffee'], preparation: 'Latte',
      servingDescription: '1 cup', notes: '', updatedAt: 1, ingredients: [],
    }],
  });
  let calls = 0;
  const provider: NutritionProvider = {
    id: 'drifting', sourceType: 'official', supports: () => true,
    async lookup(name) {
      calls++;
      return [{
        id: name.foodName, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
        matchedFood: name.foodName,
        nutrition: { calories: calls === 1 ? 120 : 150, protein: 6, carbohydrates: 12, fat: 4 },
        basis: 'serving', serving: { description: '1 cup', ml: 240 }, exactness: 'exact',
      }];
    },
  };
  const cache = createMemoryCache();
  const ctx = { ...ctxFor(filterCoffee, [provider]), cache };
  const first = await resolveFood('Coffee', ctx);
  const second = await resolveFood('Coffee', ctx);
  assert.equal(calls, 1);
  assert.equal(first.selected?.calories, 120);
  assert.equal(second.selected?.calories, 120);
});

await check('preferences: explicit black coffee overrides latte default', async () => {
  const coffee = profile({
    definitions: [{
      id: 'coffee', name: 'Coffee', aliases: [], preparation: 'Latte', servingDescription: '1 cup',
      notes: '', updatedAt: 1,
      ingredients: [
        { id: 'm', name: 'Milk', quantity: 200, unit: 'ml' },
        { id: 'e', name: 'Espresso', quantity: 30, unit: 'ml' },
      ],
    }],
  });
  const provider = lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 5, protein: 0, carbohydrates: 1, fat: 0 },
    basis: 'serving', serving: { description: '1 cup', ml: 240 }, exactness: 'exact',
  }]);
  const r = await resolveFood('Black coffee', ctxFor(coffee, [provider]));
  assert.equal(r.personalized, undefined);
  assert.equal(r.identification.foodName, 'Black Coffee');
  assert.equal(r.selected?.calories, 5);
});

await check('preferences: vegetarian diet flags meat and requires confirmation', async () => {
  const veg = profile({ dietType: 'vegetarian' });
  const provider = lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 250, protein: 25, carbohydrates: 5, fat: 15 },
    basis: 'serving', serving: { description: '1 bowl', grams: 200 }, exactness: 'exact',
  }]);
  const r = await resolveFood('Chicken curry', ctxFor(veg, [provider]));
  assert.equal(r.requiresConfirmation, true);
  assert.ok(r.restrictionConflicts?.some(c => c.toLowerCase().includes('vegetarian diet: chicken')));
  assert.ok(r.warnings.some(w => w.includes('saved restriction')));
});

await check('preferences: allergy conflict blocks saved definition and warns', async () => {
  const allergic = profile({
    allergies: ['peanut'],
    definitions: [{
      id: 'salad', name: 'Salad', aliases: [], preparation: 'Peanut salad', servingDescription: '',
      notes: '', updatedAt: 1,
      ingredients: [{ id: 'p', name: 'Peanut', quantity: 20, unit: 'g' }],
    }],
  });
  const provider = lookupProvider(name => [per100(name, 100)]);
  const r = await resolveFood('Salad', ctxFor(allergic, [provider]));
  assert.equal(r.personalized, undefined);
  assert.equal(r.requiresConfirmation, true);
  assert.ok(r.restrictionConflicts?.some(c => c.toLowerCase().includes('allergy: peanut')));
  assert.ok(r.warnings.some(w => w.includes('may conflict with a restriction')));
});

await check('preferences: missing ingredient quantities warn and stay estimated', async () => {
  const sandwich = profile({
    definitions: [{
      id: 'sandwich', name: 'Sandwich', aliases: [], preparation: '', servingDescription: '',
      notes: '', updatedAt: 1,
      ingredients: [{ id: 'b', name: 'Brown bread', unit: 'slice' }],
    }],
  });
  const provider = lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'government-db', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 80, protein: 3, carbohydrates: 15, fat: 1 },
    basis: 'serving', serving: { description: '1 slice', grams: 30, pieces: 1 }, exactness: 'exact',
  }]);
  const r = await resolveFood('Sandwich', ctxFor(sandwich, [provider]));
  assert.equal(r.personalized?.definitionName, 'Sandwich');
  assert.equal(r.requiresConfirmation, true);
  assert.equal(r.confidence, 'estimated');
  assert.equal(r.selected?.evidence.confidence, 'estimated');
  assert.ok(r.warnings.some(w => w.includes('No saved quantity for Brown bread')));
  assert.equal(r.selected?.calories, 80);
});

await check('preferences: similar definitions match the most specific name', async () => {
  const profileWithTwo = profile({
    definitions: [
      { id: 'coffee', name: 'Coffee', aliases: [], preparation: 'Latte', servingDescription: '', notes: '', updatedAt: 1, ingredients: [] },
      { id: 'iced', name: 'Iced Coffee', aliases: [], preparation: 'Cold brew', servingDescription: '', notes: '', updatedAt: 1, ingredients: [] },
    ],
  });
  const provider = lookupProvider(name => [per100(name, name === 'Latte' ? 70 : 10, '100ml')]);
  const iced = await resolveFood('Iced coffee', ctxFor(profileWithTwo, [provider]));
  const hot = await resolveFood('Coffee', ctxFor(profileWithTwo, [provider]));
  assert.equal(iced.personalized?.definitionId, 'iced');
  assert.equal(hot.personalized?.definitionId, 'coffee');
});

await check('preferences: suggestions wait for repeated corrections and never overwrite silently', () => {
  let p = profile();
  assert.equal(shouldOfferUsualSuggestion(p, 'Toast', 'Brown bread toast'), false);
  p = recordCorrection(p, 'Toast', 'Brown bread toast');
  assert.equal(shouldOfferUsualSuggestion(p, 'Toast', 'Brown bread toast'), true);
  p = saveUsualPreparation(p, 'Toast', 'Brown bread toast');
  assert.equal(p.definitions[0].name, 'Toast');
  assert.equal(p.definitions[0].preparation, 'Brown bread toast');
  assert.equal(shouldOfferUsualSuggestion(p, 'Toast', 'Brown bread toast'), false);
  const disabled = profile({ suggestionsEnabled: false, corrections: { toast: 5 } });
  assert.equal(shouldOfferUsualSuggestion(disabled, 'Toast', 'Brown bread toast'), false);
});

await check('preferences: account switching does not leak profiles and same-account edits merge by recency', () => {
  const accountA = profile({ dietType: 'vegetarian', updatedAt: 10 });
  const current: Settings = { ...DEFAULT_SETTINGS, foodProfile: accountA, profileOwnerId: 'user-a' };
  const accountBRemote = { ...DEFAULT_SETTINGS, profileOwnerId: 'user-b' } as Partial<Settings>;
  const switched = mergeRemoteSettings(accountBRemote, current);
  assert.equal(switched.foodProfile.dietType, 'none');
  assert.equal(switched.profileOwnerId, 'user-b');

  const accountBProfile = profile({ dietType: 'pescatarian', updatedAt: 20 });
  const switchedWithProfile = mergeRemoteSettings(
    { ...DEFAULT_SETTINGS, profileOwnerId: 'user-b', foodProfile: accountBProfile },
    current,
  );
  assert.equal(switchedWithProfile.foodProfile.dietType, 'pescatarian');

  const newerRemote = { ...DEFAULT_SETTINGS, profileOwnerId: 'user-a', foodProfile: profile({ dietType: 'vegan', updatedAt: 99 }) };
  const mergedRemote = mergeRemoteSettings(newerRemote, current);
  assert.equal(mergedRemote.foodProfile.dietType, 'vegan');

  const olderRemote = { ...DEFAULT_SETTINGS, profileOwnerId: 'user-a', foodProfile: profile({ dietType: 'vegan', updatedAt: 5 }) };
  const mergedLocal = mergeRemoteSettings(olderRemote, current);
  assert.equal(mergedLocal.foodProfile.dietType, 'vegetarian');
});

await check('preferences: offline storage selects the owner row and isolates other accounts', () => {
  const storedA = profile({ dietType: 'vegan', updatedAt: 50 });
  const onlineA = selectOwnedFoodProfile('user-a', storedA, 'user-a', profile({ dietType: 'none' }));
  assert.equal(onlineA.foodProfile.dietType, 'vegan');
  assert.equal(onlineA.profileOwnerId, 'user-a');

  // Account B has no stored row; account A's legacy value must not leak into B.
  const isolatedB = selectOwnedFoodProfile('user-b', undefined, 'user-a', storedA);
  assert.equal(isolatedB.foodProfile.dietType, 'none');
  assert.equal(isolatedB.profileOwnerId, 'user-b');

  // Same-owner legacy profile (no row yet) still migrates once.
  const legacy = selectOwnedFoodProfile('user-a', undefined, 'user-a', storedA);
  assert.equal(legacy.foodProfile.dietType, 'vegan');

  // Signed-out local owner never adopts a profile stamped with an account id.
  const local = selectOwnedFoodProfile('local', undefined, 'user-a', storedA);
  assert.equal(local.foodProfile.dietType, 'none');
  assert.equal(local.profileOwnerId, 'local');

  // Word-boundary conflicts avoid substring false positives like egg/eggless.
  const eggFree = resolveFood('Eggless cake', ctxFor(profile({ dietType: 'vegetarian' }), [lookupProvider(name => [{
    id: name, sourceName: 'Reference', sourceType: 'official', retrievedAt: NOW,
    matchedFood: name, nutrition: { calories: 200, protein: 4, carbohydrates: 30, fat: 8 },
    basis: 'serving', serving: { description: '1 slice', grams: 80 }, exactness: 'exact',
  }])]));
  return eggFree.then(r => {
    assert.equal(r.restrictionConflicts, undefined);
  });
});

await check('preferences: profile persists through normalization and sync payload excludes local owner marker', () => {
  const p = normalizeFoodProfile({
    dietType: 'eggetarian', allergies: ['peanut'], cookingMethods: ['grilled'],
    definitions: [{ name: 'Coffee', ingredients: [{ name: 'Milk', quantity: 150, unit: 'ml' }] }],
  });
  const roundtrip = normalizeFoodProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(roundtrip.allergies, ['peanut']);
  assert.equal(roundtrip.definitions[0].ingredients[0].quantity, 150);
  const payload = toSyncPayload({ ...DEFAULT_SETTINGS, foodProfile: p, profileOwnerId: 'user-a' });
  assert.equal(payload.profileOwnerId, undefined);
  assert.deepEqual((payload.foodProfile as PersonalFoodProfile).allergies, ['peanut']);
});

console.log(`\n${passed} checks passed`);
