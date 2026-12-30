import type { Settings, MacroTargets } from '../types';
import { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL } from './ai';
import { deriveDarkPalette } from './theme';
import { DEFAULT_FOOD_PROFILE } from './preferences';
import { DEFAULT_PINNED_MICRONUTRIENTS } from './micronutrients';

export const DEFAULT_TARGETS: MacroTargets = {
  calories: 2500,
  protein: 150,
  carbs: 300,
  fat: 80,
};

export const COASTAL_PALETTE = {
  accent: '#78952D',
  blue: '#243F83',
  background: '#FFFFFF',
  card: '#FFFDF7',
  ink: '#25345B',
  muted: '#6F7890',
  line: '#D7CEB9',
};

const DARK_PALETTE = deriveDarkPalette({
  accentColor: COASTAL_PALETTE.accent,
  bgColor: COASTAL_PALETTE.background,
  cardColor: COASTAL_PALETTE.card,
  fontColor: COASTAL_PALETTE.ink,
});

export const DEFAULT_SETTINGS: Settings = {
  foodProfile: DEFAULT_FOOD_PROFILE,
  profileOwnerId: '',
  themePreset: 'coastal',
  accentColor: COASTAL_PALETTE.accent,
  bgColor: COASTAL_PALETTE.background,
  cardColor: COASTAL_PALETTE.card,
  fontColor: COASTAL_PALETTE.ink,
  dayStartHour: 5,
  aiProvider: 'groq',
  groqApiKey: '',
  groqModel: DEFAULT_GROQ_MODEL,
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  targets: DEFAULT_TARGETS,
  confirmationMode: 'smart',
  micronutrientTargets: {},
  micronutrientPinned: DEFAULT_PINNED_MICRONUTRIENTS,
  micronutrientDisabled: [],
  useSystemTheme: false,
  themeMode: 'system',
  ...DARK_PALETTE,
};
