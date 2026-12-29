import type { FoodIdentification, PortionUnit } from './nutrition/types';

export type DietType = 'none' | 'vegetarian' | 'eggetarian' | 'vegan' | 'non-vegetarian' | 'pescatarian' | 'custom';
export type SpicePreference = 'none' | 'mild' | 'medium' | 'hot';
export type SweetnessPreference = 'none' | 'low' | 'medium' | 'high';
export type PortionPreference = 'small' | 'medium' | 'large';
export type IngredientUnit = 'g' | 'ml' | 'piece' | 'slice' | 'cup' | 'tbsp' | 'tsp' | 'serving';

export const DIET_TYPES: { value: DietType; label: string }[] = [
  { value: 'none', label: 'No specific diet' },
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'non-vegetarian', label: 'Non-vegetarian' },
  { value: 'pescatarian', label: 'Pescatarian' },
  { value: 'custom', label: 'Custom' },
];

export const SPICE_LEVELS: SpicePreference[] = ['none', 'mild', 'medium', 'hot'];
export const SWEETNESS_LEVELS: SweetnessPreference[] = ['none', 'low', 'medium', 'high'];
export const PORTION_SIZES: PortionPreference[] = ['small', 'medium', 'large'];
export const INGREDIENT_UNITS: IngredientUnit[] = ['g', 'ml', 'piece', 'slice', 'cup', 'tbsp', 'tsp', 'serving'];

export interface FoodIngredient {
  id: string;
  name: string;
  quantity?: number;
  unit: IngredientUnit;
}

export interface FoodDefinition {
  id: string;
  name: string;
  aliases: string[];
  preparation: string;
  ingredients: FoodIngredient[];
  servingDescription: string;
  notes: string;
  updatedAt: number;
}

export interface PersonalFoodProfile {
  dietType: DietType;
  customDiet: string;
  allergies: string[];
  intolerances: string[];
  avoidIngredients: string[];
  restrictions: string[];
  cookingMethods: string[];
  spice: SpicePreference;
  sweetness: SweetnessPreference;
  milkPreference: string;
  portionSize: PortionPreference;
  otherPreferences: string;
  definitions: FoodDefinition[];
  suggestionsEnabled: boolean;
  /** Count of user corrections per original description, used for suggestions. */
  corrections: Record<string, number>;
  updatedAt: number;
}

export const DEFAULT_FOOD_PROFILE: PersonalFoodProfile = {
  dietType: 'none',
  customDiet: '',
  allergies: [],
  intolerances: [],
  avoidIngredients: [],
  restrictions: [],
  cookingMethods: [],
  spice: 'medium',
  sweetness: 'medium',
  milkPreference: '',
  portionSize: 'medium',
  otherPreferences: '',
  definitions: [],
  suggestionsEnabled: true,
  corrections: {},
  updatedAt: 0,
};

const cleanList = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.map(v => String(v).trim()).filter(Boolean))]
  : typeof value === 'string'
    ? [...new Set(value.split(/[,\n]/).map(v => v.trim()).filter(Boolean))]
    : [];

const cleanText = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const cleanNumber = (value: unknown): number | undefined => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
};

export function normalizeFoodDefinition(raw: unknown, fallbackNow = Date.now()): FoodDefinition {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ingredientsRaw = Array.isArray(r.ingredients) ? r.ingredients : [];
  return {
    id: cleanText(r.id) || crypto.randomUUID(),
    name: cleanText(r.name),
    aliases: cleanList(r.aliases ?? (cleanText(r.alias) ? [r.alias] : [])),
    preparation: cleanText(r.preparation),
    ingredients: ingredientsRaw.map((item, index) => {
      const i = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        id: cleanText(i.id) || `${index}-${cleanText(i.name) || 'item'}`,
        name: cleanText(i.name),
        quantity: cleanNumber(i.quantity),
        unit: INGREDIENT_UNITS.includes(i.unit as IngredientUnit) ? i.unit as IngredientUnit : 'g',
      };
    }).filter(i => i.name),
    servingDescription: cleanText(r.servingDescription),
    notes: cleanText(r.notes),
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : fallbackNow,
  };
}

export function normalizeFoodProfile(raw: unknown): PersonalFoodProfile {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const dietType = DIET_TYPES.some(d => d.value === r.dietType) ? r.dietType as DietType : 'none';
  const spice = SPICE_LEVELS.includes(r.spice as SpicePreference) ? r.spice as SpicePreference : DEFAULT_FOOD_PROFILE.spice;
  const sweetness = SWEETNESS_LEVELS.includes(r.sweetness as SweetnessPreference) ? r.sweetness as SweetnessPreference : DEFAULT_FOOD_PROFILE.sweetness;
  const portionSize = PORTION_SIZES.includes(r.portionSize as PortionPreference) ? r.portionSize as PortionPreference : DEFAULT_FOOD_PROFILE.portionSize;
  const definitions = (Array.isArray(r.definitions) ? r.definitions : [])
    .map(d => normalizeFoodDefinition(d))
    .filter(d => d.name);
  const corrections: Record<string, number> = {};
  if (r.corrections && typeof r.corrections === 'object') {
    for (const [key, value] of Object.entries(r.corrections as Record<string, unknown>)) {
      if (typeof value === 'number' && value > 0) corrections[key] = Math.floor(value);
    }
  }
  return {
    dietType,
    customDiet: cleanText(r.customDiet),
    allergies: cleanList(r.allergies),
    intolerances: cleanList(r.intolerances),
    avoidIngredients: cleanList(r.avoidIngredients),
    restrictions: cleanList(r.restrictions),
    cookingMethods: cleanList(r.cookingMethods),
    spice,
    sweetness,
    milkPreference: cleanText(r.milkPreference),
    portionSize,
    otherPreferences: cleanText(r.otherPreferences),
    definitions,
    suggestionsEnabled: r.suggestionsEnabled !== false,
    corrections,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
  };
}

/**
 * Pick the dietary profile belonging to a local owner id. Legacy single-profile
 * installs (no owner marker) migrate once; a profile stamped with another
 * account/owner is never adopted, so accounts cannot see each other's data.
 */
export function selectOwnedFoodProfile(
  ownerId: string,
  storedProfile: unknown,
  legacyOwner: unknown,
  legacyProfile: unknown,
): { foodProfile: PersonalFoodProfile; profileOwnerId: string } {
  const hasLegacyOwner = typeof legacyOwner === 'string' && legacyOwner.length > 0;
  const canAdoptLegacy = !hasLegacyOwner || legacyOwner === ownerId;
  const chosen = storedProfile !== undefined
    ? storedProfile
    : canAdoptLegacy ? legacyProfile : undefined;
  return {
    foodProfile: normalizeFoodProfile(chosen ?? DEFAULT_FOOD_PROFILE),
    profileOwnerId: ownerId,
  };
}

export function hasActivePreferences(profile: PersonalFoodProfile | undefined): boolean {
  if (!profile) return false;
  return profile.dietType !== 'none' || profile.definitions.length > 0 ||
    profile.allergies.length > 0 || profile.intolerances.length > 0 ||
    profile.avoidIngredients.length > 0 || profile.restrictions.length > 0;
}

export function normalizeFoodKey(value: string): string {
  const base = value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) return '';
  const words = base.split(' ');
  const last = words[words.length - 1];
  if (last.length > 3 && last.endsWith('s') && !/(ss|us|is)$/.test(last)) words[words.length - 1] = last.slice(0, -1);
  return words.join(' ');
}

function containsPhrase(haystack: string, needle: string): boolean {
  const h = normalizeFoodKey(haystack);
  const n = normalizeFoodKey(needle);
  if (!h || !n) return false;
  const pattern = new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
  return pattern.test(h);
}

const DIET_FORBIDDEN: Record<Exclude<DietType, 'none' | 'non-vegetarian' | 'custom'>, string[]> = {
  vegetarian: ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'duck', 'fish', 'prawn', 'prawns', 'shrimp', 'seafood', 'crab', 'lobster', 'tuna', 'salmon', 'anchovy', 'anchovies', 'egg', 'eggs', 'omelette', 'omelet', 'mayonnaise', 'mayo', 'gelatin', 'keema'],
  eggetarian: ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'duck', 'fish', 'prawn', 'prawns', 'shrimp', 'seafood', 'crab', 'lobster', 'tuna', 'salmon', 'anchovy', 'anchovies', 'gelatin', 'keema'],
  vegan: ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'duck', 'fish', 'prawn', 'prawns', 'shrimp', 'seafood', 'crab', 'lobster', 'tuna', 'salmon', 'anchovy', 'anchovies', 'egg', 'eggs', 'omelette', 'omelet', 'mayonnaise', 'mayo', 'gelatin', 'keema', 'milk', 'paneer', 'cheese', 'butter', 'ghee', 'curd', 'yogurt', 'yoghurt', 'cream', 'lassi', 'khoya', 'malai'],
  pescatarian: ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'duck', 'gelatin', 'keema'],
};

/** Hard restriction conflicts found in free text or ingredient names. */
export function findPreferenceConflicts(profile: PersonalFoodProfile | undefined, texts: string[]): string[] {
  if (!profile) return [];
  const conflicts: string[] = [];
  const labels: [string, string[]][] = [
    ['allergy', profile.allergies],
    ['intolerance', profile.intolerances],
    ['ingredient to avoid', profile.avoidIngredients],
    ['restriction', profile.restrictions],
  ];
  for (const [label, items] of labels) {
    for (const item of items) {
      if (texts.some(text => containsPhrase(text, item))) conflicts.push(`${label}: ${item}`);
    }
  }
  if (profile.dietType !== 'none' && profile.dietType !== 'non-vegetarian' && profile.dietType !== 'custom') {
    const dietLabel = DIET_TYPES.find(d => d.value === profile.dietType)?.label ?? profile.dietType;
    for (const word of DIET_FORBIDDEN[profile.dietType as keyof typeof DIET_FORBIDDEN]) {
      if (texts.some(text => containsPhrase(text, word))) conflicts.push(`${dietLabel} diet: ${word}`);
    }
  }
  return [...new Set(conflicts)];
}

export interface PersonalPreferenceMatch {
  definition: FoodDefinition;
  queries: { query: string; ingredientName: string; missingQuantity: boolean; estimatedQuery: boolean }[];
  conflicts: string[];
  warnings: string[];
  requiresConfirmation: boolean;
}

const EXPLICIT_AMOUNT_UNITS: PortionUnit[] = ['gram', 'kilogram', 'millilitre', 'litre'];

const GENERIC_MILK = new Set(['milk', 'whole milk', 'regular milk', 'toned milk']);

function applyGlobalIngredientPreference(name: string, profile: PersonalFoodProfile): string {
  const key = normalizeFoodKey(name);
  if (profile.milkPreference && GENERIC_MILK.has(key)) return profile.milkPreference;
  return name;
}

function ingredientQuery(name: string, quantity: number | undefined, unit: IngredientUnit): string {
  if (quantity === undefined) return name;
  return `${quantity} ${unit} ${name}`;
}

/**
 * Return the matching saved definition only when the input names that food
 * without extra explicit qualifiers. Extra qualifiers (for example "black"
 * in "black coffee") are an explicit override and skip the saved default.
 */
export function matchPersonalPreference(profile: PersonalFoodProfile | undefined, id: FoodIdentification): PersonalPreferenceMatch | null {
  if (!profile || profile.definitions.length === 0) return null;
  if (id.quantityExplicit && EXPLICIT_AMOUNT_UNITS.includes(id.unit)) return null;
  // Match the full name including any guessed entity: "Filter Coffee" matches a
  // saved "Filter Coffee" but does not fall back to a generic "Coffee" alias.
  const inputKey = normalizeFoodKey(id.entity ? `${id.entity} ${id.foodName}` : id.foodName);
  if (!inputKey) return null;

  const matches = profile.definitions
    .map(definition => {
      const aliases = [definition.name, ...definition.aliases].map(normalizeFoodKey).filter(Boolean);
      const key = aliases.find(a => a === inputKey);
      return {
        definition,
        length: key?.length ?? 0,
        updatedAt: definition.updatedAt,
      };
    })
    .filter(m => m.length > 0)
    .sort((a, b) => b.length - a.length || b.updatedAt - a.updatedAt);
  if (matches.length === 0) return null;

  const definition = matches[0].definition;
  const conflicts = findPreferenceConflicts(profile, definition.ingredients.map(i => i.name));

  const warnings: string[] = [];
  let requiresConfirmation = false;
  const scale = id.quantity > 0 ? id.quantity : 1;

  if (definition.ingredients.length > 0) {
    const queries = definition.ingredients.map(ingredient => {
      const displayName = applyGlobalIngredientPreference(ingredient.name, profile);
      const quantity = ingredient.quantity !== undefined ? Math.round(ingredient.quantity * scale * 100) / 100 : undefined;
      const missingQuantity = quantity === undefined;
      if (missingQuantity) {
        warnings.push(`No saved quantity for ${ingredient.name} in "${definition.name}"; using a typical serving estimate.`);
        requiresConfirmation = true;
      }
      return {
        query: ingredientQuery(displayName, quantity, ingredient.unit),
        ingredientName: ingredient.name,
        missingQuantity,
        estimatedQuery: missingQuantity,
      };
    });
    if (definition.servingDescription) warnings.push(`Using your saved ${definition.name}: ${definition.servingDescription}`);
    else warnings.push(`Using your saved ${definition.name} definition`);
    return { definition, queries, conflicts, warnings, requiresConfirmation };
  }

  const fallback = definition.preparation.trim();
  if (!fallback) return null;
  warnings.push(`Using your saved ${definition.name} preparation: ${fallback}`);
  const scaledQuery = scale === 1 ? fallback : `${Math.round(scale * 1000) / 1000} ${fallback}`;
  return {
    definition,
    queries: [{ query: scaledQuery, ingredientName: definition.name, missingQuantity: false, estimatedQuery: true }],
    conflicts,
    warnings,
    requiresConfirmation,
  };
}

export function correctionKey(original: string): string {
  return normalizeFoodKey(original);
}

export function recordCorrection(profile: PersonalFoodProfile, original: string, description: string): PersonalFoodProfile {
  const key = correctionKey(original);
  if (!key) return profile;
  return {
    ...profile,
    corrections: { ...profile.corrections, [key]: (profile.corrections[key] ?? 0) + 1 },
    updatedAt: Date.now(),
  };
}

export function shouldOfferUsualSuggestion(
  profile: PersonalFoodProfile,
  original: string,
  description: string,
): boolean {
  if (!profile.suggestionsEnabled) return false;
  const key = correctionKey(original);
  const nextDescription = description.trim();
  if (!key || !nextDescription || normalizeFoodKey(nextDescription) === key) return false;
  if ((profile.corrections[key] ?? 0) + 1 < 2) return false;
  const existing = profile.definitions.find(d => [d.name, ...d.aliases].some(a => normalizeFoodKey(a) === key));
  if (existing && normalizeFoodKey(existing.preparation) === normalizeFoodKey(nextDescription)) return false;
  return true;
}

/** Save/update the user's usual preparation without changing any other definition. */
export function saveUsualPreparation(
  profile: PersonalFoodProfile,
  original: string,
  description: string,
  notes = '',
): PersonalFoodProfile {
  const key = correctionKey(original);
  const name = original.trim();
  const preparation = description.trim();
  const existing = profile.definitions.find(d => [d.name, ...d.aliases].some(a => normalizeFoodKey(a) === key));
  const now = Date.now();
  let definitions: FoodDefinition[];
  if (existing) {
    definitions = profile.definitions.map(d => d.id === existing.id ? { ...d, preparation, updatedAt: now } : d);
  } else {
    definitions = [...profile.definitions, {
      id: crypto.randomUUID(),
      name,
      aliases: [],
      preparation,
      ingredients: [],
      servingDescription: '',
      notes: notes.trim(),
      updatedAt: now,
    }];
  }
  const corrections = { ...profile.corrections };
  delete corrections[key];
  return { ...profile, definitions, corrections, updatedAt: now };
}
