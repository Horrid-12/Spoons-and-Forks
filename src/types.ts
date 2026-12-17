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

export interface Settings {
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
  /** Optional free USDA FoodData Central key; falls back to DEMO_KEY. */
  usdaApiKey?: string;
  targets: MacroTargets;
  useSystemTheme: boolean;
  themeMode: 'system' | 'light' | 'dark';
  darkAccentColor: string;
  darkBgColor: string;
  darkCardColor: string;
  darkFontColor: string;
}
