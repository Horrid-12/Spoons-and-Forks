import type { Settings } from '../types';

export type ThemeMode = 'light' | 'dark';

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
 * Build the CSS custom properties for a theme.
 *
 * Dark mode is derived from the user's current palette rather than replacing it:
 * paper/card are blended into deep navy, ink becomes light, and citrus/olive are
 * brightened so the same coastal identity stays legible on a dark background.
 */
export function getThemeVars(settings: Settings): Record<string, string> {
  const light = {
    '--bg': settings.bgColor,
    '--background': settings.bgColor,
    '--paper': settings.bgColor,
    '--card': settings.cardColor,
    '--surface': settings.cardColor,
    '--font': settings.fontColor,
    '--onBackground': settings.fontColor,
    '--onSurface': settings.fontColor,
    '--primary': '#243F83',
    '--ink-blue': '#243F83',
    '--onPrimary': '#FFFDF7',
    '--ivory': '#FFFDF7',
    '--accent': settings.accentColor,
    '--citrus': '#A9C448',
    '--secondary': '#78952D',
    '--muted': '#6F7890',
    '--onSurfaceVariant': '#6F7890',
    '--outlineVariant': '#D7CEB9',
    '--secondaryContainer': '#E8EEDB',
    '--onSecondaryContainer': '#43551E',
    '--primaryContainer': '#E5EAF5',
    '--plate': '#F2E8CF',
    '--pattern-a': '#243F83',
    '--pattern-b': '#FFFDF7',
    '--raised': `color-mix(in srgb, ${settings.cardColor}, black 8%)`,
    '--stripe': `color-mix(in srgb, ${settings.cardColor}, ${settings.bgColor} 55%)`,
    '--surfaceContainerLowest': blend(settings.cardColor, '#000000', 0.94),
    '--surfaceContainerLow': blend(settings.cardColor, settings.bgColor, 0.13),
    '--surfaceContainerHigh': blend(settings.cardColor, settings.bgColor, 0.25),
    '--surfaceContainerHighest': blend(settings.cardColor, settings.bgColor, 0.4),
  };

  if (settings.themeMode !== 'dark') return light;

  const bg = blend(settings.bgColor, '#101827', 0.12);
  const card = blend(settings.cardColor, '#1A2540', 0.18);
  const ink = isLight(settings.fontColor) ? settings.fontColor : blend(settings.fontColor, '#F3F1E4', 0.14);
  const citrus = isLight(settings.accentColor) ? settings.accentColor : blend(settings.accentColor, '#C4E36B', 0.38);

  return {
    ...light,
    '--bg': bg,
    '--background': bg,
    '--paper': bg,
    '--card': card,
    '--surface': card,
    '--font': ink,
    '--onBackground': ink,
    '--onSurface': ink,
    '--primary': '#8FA9E8',
    '--ink-blue': '#8FA9E8',
    '--onPrimary': '#101827',
    '--ivory': '#E8EDF7',
    '--accent': citrus,
    '--citrus': citrus,
    '--secondary': citrus,
    '--muted': '#AFB8CC',
    '--onSurfaceVariant': '#AFB8CC',
    '--outlineVariant': '#46516D',
    '--secondaryContainer': '#33421F',
    '--onSecondaryContainer': '#DCEBAF',
    '--primaryContainer': '#2A3757',
    '--plate': '#C9BFA7',
    '--pattern-a': '#101827',
    '--pattern-b': '#8FA9E8',
    '--raised': `color-mix(in srgb, ${card}, white 8%)`,
    '--stripe': `color-mix(in srgb, ${card}, white 6%)`,
    '--surfaceContainerLowest': blend(card, '#000000', 0.55),
    '--surfaceContainerLow': blend(card, bg, 0.35),
    '--surfaceContainerHigh': blend(card, '#FFFFFF', 0.08),
    '--surfaceContainerHighest': blend(card, '#FFFFFF', 0.14),
  };
}
