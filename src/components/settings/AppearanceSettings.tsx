import { useState } from 'react';
import { CheckCircle2, ChevronRight, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import type { Settings } from '../../types';
import { DEFAULT_SETTINGS } from '../../lib/defaults';
import { isAndroid } from '../../lib/platform';
import {
  deriveDarkPalette,
  getThemePreset,
  normalizeThemePreset,
  presetPalette,
  resolveThemeMode,
  THEME_PRESETS,
  type ThemeMode,
} from '../../lib/theme';
import { CheeseIcon, CitrusIcon, CoffeeIcon } from '../decor';
import { SettingsCard, SettingsSwitch, inputShellStyle, subtleRowStyle } from './shared';

interface AppearanceSettingsProps {
  settings: Settings;
  onChange: (next: Settings) => void;
}

const ColorRow = ({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) => (
  <div
    className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] border"
    style={subtleRowStyle}
  >
    <label htmlFor={id} className="text-[13px] font-medium" style={{ color: 'var(--onSurface)' }}>
      {label}
    </label>
    <div className="flex items-center gap-2 shrink-0">
      <div
        className="relative w-8 h-8 rounded-[6px] overflow-hidden border cursor-pointer"
        style={{ backgroundColor: value, borderColor: 'var(--outlineVariant)' }}
      >
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
          onChange={e => onChange(e.target.value)}
          className="settings-focus absolute inset-0 w-full h-full opacity-0 cursor-pointer p-0 border-none"
          aria-label={`Pick ${label} color`}
        />
      </div>
      <input
        id={id}
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-label={`${label} hex code`}
        className="settings-focus w-24 px-2 py-1.5 font-mono text-xs uppercase rounded-[6px] border tabular-nums"
        style={{
          backgroundColor: 'var(--card)',
          borderColor: 'var(--outlineVariant)',
          color: 'var(--onSurface)',
        }}
      />
    </div>
  </div>
);

export const AppearanceSettings = ({ settings, onChange }: AppearanceSettingsProps) => {
  const [overridesOpen, setOverridesOpen] = useState(false);
  const [paletteTab, setPaletteTab] = useState<'light' | 'dark'>(() =>
    resolveThemeMode(settings.themeMode),
  );

  const androidM3Active = isAndroid() && settings.useSystemTheme;
  const activePresetId = normalizeThemePreset(settings.themePreset);
  const isDark = resolveThemeMode(settings.themeMode) === 'dark';

  const handleModeChange = (mode: ThemeMode) => {
    onChange({ ...settings, themeMode: mode });
    setPaletteTab(resolveThemeMode(mode));
  };

  const handleResetPalette = () => {
    const preset = getThemePreset('coastal');
    onChange({
      ...settings,
      ...presetPalette(preset),
      ...deriveDarkPalette(DEFAULT_SETTINGS),
    });
  };

  const paletteKeys =
    paletteTab === 'dark'
      ? ([
          ['Accent', 'darkAccentColor'],
          ['Paper background', 'darkBgColor'],
          ['Card background', 'darkCardColor'],
          ['Ink / text', 'darkFontColor'],
        ] as const)
      : ([
          ['Accent', 'accentColor'],
          ['Paper background', 'bgColor'],
          ['Card background', 'cardColor'],
          ['Ink / text', 'fontColor'],
        ] as const);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <SettingsCard
        id="appearance-presets-heading"
        title="Theme Presets & Mode"
        subtitle="Hand-printed paper & ink palettes"
      >
        {!androidM3Active && (
          <div
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
            role="radiogroup"
            aria-label="Theme presets"
          >
            {THEME_PRESETS.map(preset => {
              const active = activePresetId === preset.id;
              const Icon =
                preset.id === 'coffee'
                  ? CoffeeIcon
                  : preset.id === 'cheese'
                    ? CheeseIcon
                    : CitrusIcon;

              const cardBg = isDark ? preset.dark.darkCardColor : preset.light.cardColor;
              const cardInk = isDark ? preset.dark.darkFontColor : preset.light.fontColor;
              const cardPrimary = isDark ? preset.tokens.dark.primary : preset.tokens.light.primary;
              const cardAccent = isDark ? preset.dark.darkAccentColor : preset.light.accentColor;
              const cardOutline = isDark ? preset.tokens.dark.outlineVariant : preset.tokens.light.outlineVariant;

              const lightSwatches = [
                preset.tokens.light.primary,
                preset.light.accentColor,
                preset.light.cardColor,
                preset.light.bgColor,
                preset.light.fontColor,
              ];
              const darkSwatches = [
                preset.tokens.dark.primary,
                preset.dark.darkAccentColor,
                preset.dark.darkCardColor,
                preset.dark.darkBgColor,
                preset.dark.darkFontColor,
              ];

              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange({ ...settings, ...presetPalette(preset) })}
                  className="settings-focus rounded-[8px] p-3 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: cardBg,
                    color: cardInk,
                    border: active
                      ? `2px solid ${cardPrimary}`
                      : `1px solid ${cardOutline}`,
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold leading-tight">
                        <Icon className="w-4 h-4 shrink-0" style={{ color: cardAccent }} />
                        {preset.name}
                      </span>
                      {active && (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0"
                          style={{ color: cardPrimary }}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-xs leading-snug opacity-80">{preset.description}</p>
                  </div>

                  <div
                    className="flex flex-col gap-1.5 pt-2 border-t"
                    style={{ borderColor: cardOutline }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-medium opacity-75">Light</span>
                      <div className="flex items-center gap-1" aria-label={`${preset.name} light palette`}>
                        {lightSwatches.map((hex, idx) => (
                          <span
                            key={idx}
                            className="w-4 h-3 rounded-[3px] border"
                            style={{
                              backgroundColor: hex,
                              borderColor: cardOutline,
                            }}
                            title={`Light: ${hex}`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-medium opacity-75">Dark</span>
                      <div className="flex items-center gap-1" aria-label={`${preset.name} dark palette`}>
                        {darkSwatches.map((hex, idx) => (
                          <span
                            key={idx}
                            className="w-4 h-3 rounded-[3px] border"
                            style={{
                              backgroundColor: hex,
                              borderColor: cardOutline,
                            }}
                            title={`Dark: ${hex}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!androidM3Active && (
          <div className="border-t" style={{ borderColor: 'var(--outlineVariant)' }} role="separator" />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="block text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
              Mode
            </span>
            <p className="text-xs mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>
              System follows your device appearance. Light and Dark keep their own palettes.
            </p>
          </div>

          <div
            className="inline-flex rounded-[6px] border p-0.5 shrink-0"
            style={subtleRowStyle}
            role="group"
            aria-label="Appearance mode"
          >
            {([
              ['system', Monitor, 'System'],
              ['light', Sun, 'Light'],
              ['dark', Moon, 'Dark'],
            ] as const).map(([mode, Icon, label]) => {
              const active = settings.themeMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleModeChange(mode)}
                  className="settings-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer min-h-[38px] sm:min-h-[32px]"
                  style={{
                    backgroundColor: active ? 'var(--card)' : 'transparent',
                    color: active ? 'var(--primary)' : 'var(--onSurfaceVariant)',
                    border: active ? '1px solid var(--outlineVariant)' : '1px solid transparent',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {isAndroid() && (
          <>
            <div className="border-t" style={{ borderColor: 'var(--outlineVariant)' }} role="separator" />

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
                  Use system Material You palette
                </span>
                <p className="text-xs mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>
                  {androidM3Active
                    ? 'Material You supplies the palette on this device; Light and Dark mode still apply.'
                    : 'Adapts accent and paper tones from your Android wallpaper.'}
                </p>
              </div>
              <SettingsSwitch
                checked={settings.useSystemTheme}
                onToggle={() => onChange({ ...settings, useSystemTheme: !settings.useSystemTheme })}
                ariaLabel="Use system Material You palette"
              />
            </div>
          </>
        )}
      </SettingsCard>

      {!androidM3Active && (
        <section
          aria-labelledby="appearance-overrides-heading"
          className="rounded-[10px] border p-4 sm:p-5 flex flex-col gap-3"
          style={{
            backgroundColor: 'var(--card)',
            borderColor: 'var(--outlineVariant)',
            color: 'var(--onSurface)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              id="appearance-overrides-heading"
              aria-expanded={overridesOpen}
              onClick={() => setOverridesOpen(prev => !prev)}
              className="settings-focus inline-flex items-center gap-2 text-base font-semibold text-left rounded-[6px] py-1 cursor-pointer"
              style={{ color: 'var(--onSurface)' }}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform ${overridesOpen ? 'rotate-90' : ''}`}
                style={{ color: 'var(--onSurfaceVariant)' }}
                aria-hidden="true"
              />
              Custom Color Overrides
            </button>

            <button
              type="button"
              onClick={handleResetPalette}
              className="settings-focus inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-2 px-2 py-1 rounded-[6px] cursor-pointer min-h-[36px]"
              style={{ color: 'var(--primary)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset palette
            </button>
          </div>

          {overridesOpen && (
            <div
              className="flex flex-col gap-3 pt-3 border-t"
              style={{ borderColor: 'var(--outlineVariant)' }}
            >
              <div
                className="inline-flex w-fit rounded-[6px] border p-0.5"
                style={subtleRowStyle}
                role="tablist"
                aria-label="Override palette mode"
              >
                {([
                  ['light', 'Light palette'],
                  ['dark', 'Dark palette'],
                ] as const).map(([tab, label]) => {
                  const active = paletteTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPaletteTab(tab)}
                      className="settings-focus px-3 py-1.5 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                      style={{
                        backgroundColor: active ? 'var(--card)' : 'transparent',
                        color: active ? 'var(--primary)' : 'var(--onSurfaceVariant)',
                        border: active ? '1px solid var(--outlineVariant)' : '1px solid transparent',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {paletteKeys.map(([label, key]) => (
                  <ColorRow
                    key={key}
                    id={`color-${key}`}
                    label={label}
                    value={settings[key]}
                    onChange={val => onChange({ ...settings, [key]: val } as Settings)}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
