import type { Settings, ThemePresetId } from '../types';

export type ThemeMode = 'system' | 'light' | 'dark';

/** Resolve the stored preference to the theme actually shown. */
export const resolveThemeMode = (mode: ThemeMode): 'light' | 'dark' => {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

export const normalizeThemeMode = (mode: unknown): ThemeMode =>
  mode === 'light' || mode === 'dark' ? mode : 'system';

/**
 * One-time move from the old `light` default to System. `needsSave` tells the
 * caller to persist the new value; the marker keeps a later explicit Light
 * choice from being rewritten on the next launch.
 */
export const migrateThemeMode = (
  stored: unknown,
  migrationDone: boolean
): { mode: ThemeMode; needsSave: boolean } => {
  if (!migrationDone && stored === 'light') return { mode: 'system', needsSave: true };
  return { mode: normalizeThemeMode(stored), needsSave: false };
};

export type PaletteColors = Pick<Settings, 'accentColor' | 'bgColor' | 'cardColor' | 'fontColor'>;
export type DarkPalette = {
  darkAccentColor: string;
  darkBgColor: string;
  darkCardColor: string;
  darkFontColor: string;
};
export type ThemePreview = Pick<Settings, 'themeMode' | 'themePreset'> & PaletteColors & DarkPalette;

type RGB = [number, number, number];

const parseHex = (hex: string): RGB => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [0, 0, 0];
  return [0, 2, 4].map(i => parseInt(match[1].slice(i, i + 2), 16)) as RGB;
};

const toHex = ([r, g, b]: RGB): string =>
  `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** Blend two hex colours: ratio=1 returns `a`, ratio=0 returns `b`. */
export const blend = (a: string, b: string, ratio: number): string => {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return toHex([0, 1, 2].map(i => ca[i] * ratio + cb[i] * (1 - ratio)) as RGB);
};

const isLight = (hex: string): boolean => {
  const [r, g, b] = parseHex(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3;
};

/**
 * Seed a dark palette from the light one: paper/card blend into deep navy,
 * ink becomes light, and citrus is brightened. Saved once, then editable
 * independently so the colour pickers always show what is on screen.
 */
export function deriveDarkPalette(light: PaletteColors): DarkPalette {
  return {
    darkBgColor: blend(light.bgColor, '#101827', 0.12),
    darkCardColor: blend(light.cardColor, '#1A2540', 0.18),
    darkFontColor: isLight(light.fontColor) ? light.fontColor : blend(light.fontColor, '#F3F1E4', 0.14),
    darkAccentColor: isLight(light.accentColor) ? light.accentColor : blend(light.accentColor, '#C4E36B', 0.38),
  };
}

type ThemeTokens = {
  primary: string;
  onPrimary: string;
  ivory: string;
  muted: string;
  outlineVariant: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  primaryContainer: string;
  plate: string;
  patternA: string;
  patternB: string;
};

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  description: string;
  light: PaletteColors;
  dark: DarkPalette;
  tokens: { light: ThemeTokens; dark: ThemeTokens };
}

const COASTAL_LIGHT_TOKENS: ThemeTokens = {
  primary: '#243F83',
  onPrimary: '#FFFDF7',
  ivory: '#FFFDF7',
  muted: '#6F7890',
  outlineVariant: '#D7CEB9',
  secondaryContainer: '#E8EEDB',
  onSecondaryContainer: '#43551E',
  primaryContainer: '#E5EAF5',
  plate: '#F2E8CF',
  patternA: '#243F83',
  patternB: '#FFFDF7',
};

const COASTAL_DARK_TOKENS: ThemeTokens = {
  primary: '#8FA9E8',
  onPrimary: '#101827',
  ivory: '#E8EDF7',
  muted: '#AFB8CC',
  outlineVariant: '#46516D',
  secondaryContainer: '#33421F',
  onSecondaryContainer: '#DCEBAF',
  primaryContainer: '#2A3757',
  plate: '#C9BFA7',
  patternA: '#101827',
  patternB: '#8FA9E8',
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'coastal',
    name: 'Coastal',
    description: 'Citrus, cobalt and warm ivory paper.',
    light: { accentColor: '#78952D', bgColor: '#FFFFFF', cardColor: '#FFFDF7', fontColor: '#25345B' },
    dark: { darkAccentColor: '#a7c553', darkBgColor: '#2d3441', darkCardColor: '#434c61', darkFontColor: '#d6d7d1' },
    tokens: { light: COASTAL_LIGHT_TOKENS, dark: COASTAL_DARK_TOKENS },
  },
  {
    id: 'coffee',
    name: 'Coffeehouse',
    description: 'Crema, espresso ink and steamed-milk paper.',
    light: { accentColor: '#A8643A', bgColor: '#F7EFE5', cardColor: '#FFF9F0', fontColor: '#33241B' },
    dark: { darkAccentColor: '#D9975F', darkBgColor: '#1E1713', darkCardColor: '#2B211B', darkFontColor: '#F0E4D6' },
    tokens: {
      light: {
        primary: '#4A2F23',
        onPrimary: '#FFF8ED',
        ivory: '#FFF8ED',
        muted: '#7C6A5D',
        outlineVariant: '#DECBB8',
        secondaryContainer: '#EADCCB',
        onSecondaryContainer: '#4A3527',
        primaryContainer: '#E8D9CA',
        plate: '#EADBC8',
        patternA: '#4A2F23',
        patternB: '#FFF8ED',
      },
      dark: {
        primary: '#D9A47B',
        onPrimary: '#1E1713',
        ivory: '#F0E4D6',
        muted: '#B7A595',
        outlineVariant: '#4A3B31',
        secondaryContainer: '#3B2C21',
        onSecondaryContainer: '#E7C9A8',
        primaryContainer: '#3A2D24',
        plate: '#C8B49A',
        patternA: '#D9A47B',
        patternB: '#1E1713',
      },
    },
  },
  {
    id: 'cheese',
    name: 'Cheese Board',
    description: 'Bright cheddar gold, aged rind and buttery cream.',
    light: { accentColor: '#E0B22A', bgColor: '#FFFBE0', cardColor: '#FFFEF2', fontColor: '#4A3B12' },
    dark: { darkAccentColor: '#F2C94C', darkBgColor: '#241D0C', darkCardColor: '#322812', darkFontColor: '#F8EDC4' },
    tokens: {
      light: {
        primary: '#7A5614',
        onPrimary: '#FFFEF2',
        ivory: '#FFFEF2',
        muted: '#8C7C4F',
        outlineVariant: '#EBD98A',
        secondaryContainer: '#FAEFB8',
        onSecondaryContainer: '#66510F',
        primaryContainer: '#FAF0B5',
        plate: '#F8E9A6',
        patternA: '#E0B22A',
        patternB: '#FFFEF2',
      },
      dark: {
        primary: '#F2D06B',
        onPrimary: '#241D0C',
        ivory: '#F8EDC4',
        muted: '#C8B887',
        outlineVariant: '#5A4A1E',
        secondaryContainer: '#463A14',
        onSecondaryContainer: '#F5DF8F',
        primaryContainer: '#403413',
        plate: '#D6C274',
        patternA: '#F2C94C',
        patternB: '#241D0C',
      },
    },
  },
];

export const normalizeThemePreset = (value: unknown): ThemePresetId =>
  THEME_PRESETS.some(p => p.id === value) ? (value as ThemePresetId) : 'coastal';

export const getThemePreset = (id: unknown): ThemePreset =>
  THEME_PRESETS.find(p => p.id === id) ?? THEME_PRESETS[0];

/** Palette values written when a preset is picked in Settings. */
export const presetPalette = (preset: ThemePreset) => ({
  themePreset: preset.id,
  ...preset.light,
  ...preset.dark,
});

/** Build the CSS custom properties for the active theme. */
export function getThemeVars(settings: Settings): Record<string, string> {
  const dark = resolveThemeMode(settings.themeMode) === 'dark';
  const preset = getThemePreset(settings.themePreset);
  const tokens = dark ? preset.tokens.dark : preset.tokens.light;
  const seeded = deriveDarkPalette(settings);
  const palette: PaletteColors = dark
    ? {
        accentColor: settings.darkAccentColor || seeded.darkAccentColor,
        bgColor: settings.darkBgColor || seeded.darkBgColor,
        cardColor: settings.darkCardColor || seeded.darkCardColor,
        fontColor: settings.darkFontColor || seeded.darkFontColor,
      }
    : {
        accentColor: settings.accentColor,
        bgColor: settings.bgColor,
        cardColor: settings.cardColor,
        fontColor: settings.fontColor,
      };

  const vars = {
    '--bg': palette.bgColor,
    '--background': palette.bgColor,
    '--paper': palette.bgColor,
    '--card': palette.cardColor,
    '--surface': palette.cardColor,
    '--font': palette.fontColor,
    '--onBackground': palette.fontColor,
    '--onSurface': palette.fontColor,
    '--primary': tokens.primary,
    '--ink-blue': tokens.primary,
    '--onPrimary': tokens.onPrimary,
    '--ivory': tokens.ivory,
    '--accent': palette.accentColor,
    '--citrus': palette.accentColor,
    '--secondary': palette.accentColor,
    '--muted': tokens.muted,
    '--onSurfaceVariant': tokens.muted,
    '--outlineVariant': tokens.outlineVariant,
    '--secondaryContainer': tokens.secondaryContainer,
    '--onSecondaryContainer': tokens.onSecondaryContainer,
    '--primaryContainer': tokens.primaryContainer,
    '--onPrimaryContainer': dark ? tokens.ivory : tokens.primary,
    '--error': dark ? '#F2B8B5' : '#A9473E',
    '--onError': dark ? '#601410' : '#FFFDF7',
    '--errorContainer': dark ? '#5C221E' : '#F4DFD9',
    '--onErrorContainer': dark ? '#F9DEDC' : '#79352F',
    '--plate': tokens.plate,
    '--pattern-a': tokens.patternA,
    '--pattern-b': tokens.patternB,
    '--raised': dark
      ? `color-mix(in srgb, ${palette.cardColor}, white 8%)`
      : `color-mix(in srgb, ${palette.cardColor}, black 8%)`,
    '--stripe': dark
      ? `color-mix(in srgb, ${palette.cardColor}, white 6%)`
      : `color-mix(in srgb, ${palette.cardColor}, ${palette.bgColor} 55%)`,
    '--surfaceContainerLowest': blend(palette.cardColor, '#000000', dark ? 0.55 : 0.94),
    '--surfaceContainerLow': dark
      ? blend(palette.cardColor, palette.bgColor, 0.35)
      : blend(palette.cardColor, palette.bgColor, 0.13),
    '--surfaceContainerHigh': dark
      ? blend(palette.cardColor, '#FFFFFF', 0.08)
      : blend(palette.cardColor, palette.bgColor, 0.25),
    '--surfaceContainerHighest': dark
      ? blend(palette.cardColor, '#FFFFFF', 0.14)
      : blend(palette.cardColor, palette.bgColor, 0.4),
  };

  return vars;
}
