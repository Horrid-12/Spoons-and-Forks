import type { Settings } from '../types';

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

/** Build the CSS custom properties for the active theme. */
export function getThemeVars(settings: Settings): Record<string, string> {
  const dark = resolveThemeMode(settings.themeMode) === 'dark';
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
    '--primary': dark ? '#8FA9E8' : '#243F83',
    '--ink-blue': dark ? '#8FA9E8' : '#243F83',
    '--onPrimary': dark ? '#101827' : '#FFFDF7',
    '--ivory': dark ? '#E8EDF7' : '#FFFDF7',
    '--accent': palette.accentColor,
    '--citrus': palette.accentColor,
    '--secondary': palette.accentColor,
    '--muted': dark ? '#AFB8CC' : '#6F7890',
    '--onSurfaceVariant': dark ? '#AFB8CC' : '#6F7890',
    '--outlineVariant': dark ? '#46516D' : '#D7CEB9',
    '--secondaryContainer': dark ? '#33421F' : '#E8EEDB',
    '--onSecondaryContainer': dark ? '#DCEBAF' : '#43551E',
    '--primaryContainer': dark ? '#2A3757' : '#E5EAF5',
    '--plate': dark ? '#C9BFA7' : '#F2E8CF',
    '--pattern-a': dark ? '#101827' : '#243F83',
    '--pattern-b': dark ? '#8FA9E8' : '#FFFDF7',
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
