import type { PersonalFoodProfile } from './lib/preferences';
import type { MicronutrientKey, Micronutrients } from './lib/micronutrients';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface FoodEntry {
  id: string;
  timestamp: number;
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  mealType: MealType;
  /** Known micronutrient values for the consumed amount; absent means unknown, not zero. */
  micronutrients?: Micronutrients;
  // Barcode provenance (absent on pre-barcode entries).
  barcode?: string;
  nutritionSource?: 'openfoodfacts' | 'manual';
  nutritionBasis?: '100g' | '100ml' | 'serving';
  consumedAmount?: number;
  // Text-resolution provenance (absent on AI-only legacy entries).
  confidence?: 'verified' | 'strong' | 'estimated' | 'ambiguous';
  sourceName?: string;
  sourceUrl?: string;
  resolutionMethod?: string;
  evidenceJson?: string;
}

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export type AiProvider = 'groq' | 'gemini';

export type ThemePresetId = 'coastal' | 'coffee' | 'cheese';

export type ConfirmationMode = 'smart' | 'always' | 'auto_estimates';

export interface Settings {
  foodProfile: PersonalFoodProfile;
  /** Local-only marker for the account that owns the local profile copy. */
  profileOwnerId: string;
  themePreset: ThemePresetId;
  accentColor: string;
  bgColor: string;
  cardColor: string;
  fontColor: string;
  dayStartHour: number;
  aiProvider: AiProvider;
  groqApiKey: string;
  groqModel: string;
  geminiApiKey: string;
  geminiModel: string;
  targets: MacroTargets;
  confirmationMode?: ConfirmationMode;
  micronutrientTargets?: Partial<Record<MicronutrientKey, number>>;
  micronutrientPinned?: MicronutrientKey[];
  micronutrientDisabled?: MicronutrientKey[];
  useSystemTheme: boolean;
  themeMode: 'system' | 'light' | 'dark';
  darkAccentColor: string;
  darkBgColor: string;
  darkCardColor: string;
  darkFontColor: string;
}
