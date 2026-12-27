import type { NutritionBasis, NutritionValues } from '../barcode';
import type { PersonalFoodProfile } from '../preferences';

export type Confidence = 'verified' | 'strong' | 'estimated' | 'ambiguous';

export type FoodCategory = 'restaurant' | 'packaged' | 'homemade' | 'generic' | 'mixed';

export type PortionUnit =
  | 'piece' | 'slice' | 'bowl' | 'plate' | 'cup' | 'tablespoon' | 'teaspoon'
  | 'glass' | 'can' | 'pack' | 'serving'
  | 'gram' | 'kilogram' | 'millilitre' | 'litre' | 'unknown';

export type PreparationStyle =
  | 'fried' | 'grilled' | 'baked' | 'steamed' | 'boiled' | 'roasted' | 'raw' | 'homemade' | 'unknown';

export type SourceType =
  | 'official' | 'label' | 'government-db' | 'nutrition-db' | 'third-party' | 'recipe-estimate' | 'ai-estimate' | 'personal';

export type Exactness = 'exact' | 'variant' | 'generic';

export type ResolutionMethod =
  | 'published-source' | 'database-match' | 'recipe-estimate' | 'ai-estimate'
  | 'ai-assisted-research' | 'mixed-components' | 'personal-preference' | 'unresolved';

export interface ParsedQuantity {
  value: number;
  unit: PortionUnit;
  explicit: boolean;
  /** Original count/unit text, e.g. "two", "2 x 250 g". */
  text?: string;
}

export interface FoodIdentification {
  original: string;
  /** Item name with quantity, brand and connectors stripped. */
  foodName: string;
  /** Restaurant or brand guessed from the text. Confirmed by providers when matched. */
  entity?: string;
  entitySource: 'none' | 'text' | 'provider';
  menuItem?: string;
  category: FoodCategory;
  preparation: PreparationStyle;
  variants: string[];
  quantity: number;
  unit: PortionUnit;
  quantityExplicit: boolean;
  country?: string;
  searchTerms: string[];
  ambiguities: string[];
  /** Set when the input splits into separately resolved components. */
  components?: string[];
}

export interface ServingInfo {
  description?: string;
  grams?: number;
  ml?: number;
  pieces?: number;
  /** Total package weight, when the source states it. */
  packGrams?: number;
}

export interface SourceCandidate {
  id: string;
  sourceName: string;
  sourceUrl?: string;
  sourceType: SourceType;
  retrievedAt: number;
  publishedAt?: string;
  matchedFood: string;
  entity?: string;
  country?: string;
  /** Values on `basis`. Undefined fields mean unknown, never zero. */
  nutrition: NutritionValues;
  basis: NutritionBasis;
  serving?: ServingInfo;
  servingWeightGrams?: number;
  exactness: Exactness;
  variantTags?: string[];
  /** True when nutrition was inferred rather than published by the source. */
  inferred?: boolean;
  /** True when an AI research model extracted values from the cited page. */
  aiAssisted?: boolean;
  evidenceNote?: string;
}

export interface ValidationIssue {
  code:
    | 'missing_calories' | 'missing_serving' | 'energy_mismatch' | 'implausible_density'
    | 'negative_value' | 'unit_mismatch' | 'serving_basis_mismatch' | 'missing_macros';
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  issues: ValidationIssue[];
  /** Atwater estimate from macros, when macros are present. */
  atwaterKcal?: number;
}

export interface RankedCandidate {
  candidate: SourceCandidate;
  score: number;
  reasons: string[];
  validation: ValidationReport;
}

export interface Evidence {
  sourceName: string;
  sourceUrl?: string;
  sourceType: SourceType;
  retrievedAt: number;
  publishedAt?: string;
  matchedFood: string;
  servingDescription?: string;
  servingBasis: NutritionBasis;
  servingWeightGrams?: number;
  nutritionPerBasis: NutritionValues;
  resolutionMethod: ResolutionMethod;
  confidence: Confidence;
  exactness: Exactness;
  inferred: boolean;
  aiAssisted?: boolean;
  notes?: string;
}

export interface ResolvedNutrition {
  candidateId: string;
  foodName: string;
  entity?: string;
  quantity: number;
  unit: PortionUnit;
  servingDescription: string;
  basis: NutritionBasis;
  /** Values exactly as published by the source on its basis. */
  sourceValues: NutritionValues;
  /** Amount consumed expressed in source-basis units (g, ml or servings). */
  consumedAmount: number;
  consumedGrams?: number;
  values: NutritionValues;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  evidence: Evidence;
  validation: ValidationReport;
}

export interface NutritionResolution {
  identification: FoodIdentification;
  selected?: ResolvedNutrition;
  alternatives: ResolvedNutrition[];
  evidence: Evidence[];
  confidence: Confidence;
  method: ResolutionMethod;
  warnings: string[];
  requiresConfirmation: boolean;
  cached: boolean;
  lookupMs: number;
  componentResults?: NutritionResolution[];
  providerStatus?: ProviderStatus[];
  /** True when no source produced values; UI should ask for correction. */
  unresolved: boolean;
  /** Set when a saved personal food definition supplied the composition. */
  personalized?: { definitionId: string; definitionName: string };
  /** Hard dietary restriction conflicts that require explicit confirmation. */
  restrictionConflicts?: string[];
}

export interface ProviderStatus {
  provider: string;
  ok: boolean;
  candidates: number;
  error?: string;
  ms: number;
}

export interface ResolveContext {
  geminiApiKey?: string;
  geminiModel?: string;
  groqApiKey?: string;
  groqModel?: string;
  aiProvider?: 'groq' | 'gemini';
  /** Region hint used only to break ties between identical chains. */
  country?: string;
  now?: () => number;
  timeoutMs?: number;
  cache?: ResolutionCache;
  providers?: NutritionProvider[];
  /** Disable AI estimation/fallback (used for deterministic tests). */
  disableAi?: boolean;
  /** Personal dietary profile applied before provider lookup. */
  preferences?: PersonalFoodProfile;
  /** Internal guard so saved definitions do not recursively re-apply themselves. */
  skipPersonal?: boolean;
}

export interface NutritionProvider {
  id: string;
  /** Source type used for ranking when the provider does not set one. */
  sourceType: SourceType;
  supports(id: FoodIdentification): boolean;
  lookup(id: FoodIdentification, signal: AbortSignal, ctx: ResolveContext): Promise<SourceCandidate[]>;
}

export interface CacheRecord {
  key: string;
  resolution: NutritionResolution;
  sourceType: SourceType;
  fetchedAt: number;
  expiresAt: number;
}

export interface ResolutionCache {
  get(key: string): Promise<CacheRecord | null>;
  put(record: CacheRecord): Promise<void>;
}
