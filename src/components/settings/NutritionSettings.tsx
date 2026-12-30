import { useState } from 'react';
import { Pin } from 'lucide-react';
import type { Settings } from '../../types';
import {
  DEFAULT_PINNED_MICRONUTRIENTS,
  effectiveDailyValue,
  MICRONUTRIENT_BY_KEY,
  MICRONUTRIENT_DEFINITIONS,
  type MicronutrientGroup,
  type MicronutrientKey,
} from '../../lib/micronutrients';
import { SettingsCard, SettingsSwitch, inputShellClass, inputShellStyle, subtleRowStyle } from './shared';

interface NutritionSettingsProps {
  settings: Settings;
  onChange: (next: Settings) => void;
}

type MicroFilter = 'all' | MicronutrientGroup;

const HOURS = Array.from({ length: 24 }, (_, hour) => {
  const period = hour < 12 ? 'AM' : 'PM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return {
    value: hour,
    label: `${String(displayHour).padStart(2, '0')}:00 ${period}`,
  };
});

const formatHourShort = (hour: number): string => {
  const normalized = Math.max(0, Math.min(23, Math.floor(hour)));
  const period = normalized < 12 ? 'AM' : 'PM';
  const display = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${display} ${period}`;
};

export const NutritionSettings = ({ settings, onChange }: NutritionSettingsProps) => {
  const [filter, setFilter] = useState<MicroFilter>('all');

  const customTargets = settings.micronutrientTargets ?? {};
  const pinnedList = settings.micronutrientPinned ?? DEFAULT_PINNED_MICRONUTRIENTS;
  const disabledList = settings.micronutrientDisabled ?? [];
  const pinnedSet = new Set<MicronutrientKey>(pinnedList);
  const disabledSet = new Set<MicronutrientKey>(disabledList);

  const visibleNutrients = filter === 'all'
    ? MICRONUTRIENT_DEFINITIONS
    : MICRONUTRIENT_DEFINITIONS.filter(d => d.group === filter);

  const vitaminCount = MICRONUTRIENT_DEFINITIONS.filter(d => d.group === 'vitamin').length;
  const mineralCount = MICRONUTRIENT_DEFINITIONS.filter(d => d.group === 'mineral').length;

  const updateMacro = (key: keyof Settings['targets'], raw: string) => {
    const numeric = Number(raw);
    onChange({
      ...settings,
      targets: {
        ...settings.targets,
        [key]: Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric) : 0,
      },
    });
  };

  const updateMicroTarget = (key: MicronutrientKey, raw: string) => {
    const trimmed = raw.trim();
    const next = { ...customTargets };
    if (!trimmed) {
      delete next[key];
      onChange({ ...settings, micronutrientTargets: next });
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    if (parsed === MICRONUTRIENT_BY_KEY[key].dailyValue) {
      delete next[key];
    } else {
      next[key] = Math.round(parsed * 1000) / 1000;
    }
    onChange({ ...settings, micronutrientTargets: next });
  };

  const togglePin = (key: MicronutrientKey) => {
    const next = pinnedSet.has(key)
      ? pinnedList.filter(k => k !== key)
      : [...pinnedList, key];
    onChange({ ...settings, micronutrientPinned: next });
  };

  const toggleEnabled = (key: MicronutrientKey) => {
    const next = disabledSet.has(key)
      ? disabledList.filter(k => k !== key)
      : [...disabledList, key];
    onChange({ ...settings, micronutrientDisabled: next });
  };

  const resetToFdaDv = () => {
    onChange({ ...settings, micronutrientTargets: {} });
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <SettingsCard
        id="nutrition-macros-heading"
        title="Daily Macros & Schedule"
        subtitle="Daily baseline targets"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {([
            ['Calories', 'calories', 'kcal'],
            ['Protein', 'protein', 'g'],
            ['Carbs', 'carbs', 'g'],
            ['Fat', 'fat', 'g'],
          ] as const).map(([label, key, unit]) => (
            <label key={key} className="flex flex-col gap-1.5">
              <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                {label}
              </span>
              <div className={`${inputShellClass} justify-between px-3`} style={inputShellStyle}>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={settings.targets[key]}
                  onChange={e => updateMacro(key, e.target.value)}
                  className="w-full bg-transparent border-0 p-0 text-sm font-semibold tabular-nums"
                  style={{ color: 'var(--onSurface)' }}
                />
                <span className="text-xs font-medium ml-1.5 shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>
                  {unit}
                </span>
              </div>
            </label>
          ))}
        </div>

        <div className="border-t" style={{ borderColor: 'var(--outlineVariant)' }} role="separator" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <label
              htmlFor="settings-day-start"
              className="text-[13px] font-semibold"
              style={{ color: 'var(--onSurface)' }}
            >
              Logical day starts at
            </label>
            <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
              Late-night meals logged before {formatHourShort(settings.dayStartHour)} count toward the previous day.
            </p>
          </div>
          <select
            id="settings-day-start"
            value={settings.dayStartHour}
            onChange={e =>
              onChange({
                ...settings,
                dayStartHour: Math.max(0, Math.min(23, Number(e.target.value))),
              })
            }
            className="settings-focus rounded-[6px] border px-3 py-2 text-sm font-semibold tabular-nums cursor-pointer min-h-[44px] sm:min-h-[38px]"
            style={inputShellStyle}
          >
            {HOURS.map(h => (
              <option key={h.value} value={h.value} style={{ backgroundColor: 'var(--card)', color: 'var(--onSurface)' }}>
                {h.label}
              </option>
            ))}
          </select>
        </div>
      </SettingsCard>

      <SettingsCard
        id="nutrition-micros-heading"
        title="Micronutrients & Dashboard Pins"
        subtitle="Unreported label values stay blank instead of zero"
        action={
          <button
            type="button"
            onClick={resetToFdaDv}
            className="settings-focus text-xs font-semibold underline underline-offset-2 px-2 py-1 rounded-[6px] cursor-pointer min-h-[36px]"
            style={{ color: 'var(--primary)' }}
          >
            Reset to FDA DV
          </button>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter micronutrients">
            {([
              ['all', `All (${MICRONUTRIENT_DEFINITIONS.length})`],
              ['vitamin', `Vitamins (${vitaminCount})`],
              ['mineral', `Minerals (${mineralCount})`],
            ] as const).map(([key, label]) => {
              const active = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(key)}
                  className="settings-focus px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer min-h-[36px]"
                  style={{
                    backgroundColor: active ? 'var(--primary)' : 'var(--surfaceContainerLow)',
                    borderColor: active ? 'var(--primary)' : 'var(--outlineVariant)',
                    color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <span className="text-xs tabular-nums" style={{ color: 'var(--onSurfaceVariant)' }}>
            {pinnedList.length} pinned to dashboard
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {visibleNutrients.map(def => {
            const pinned = pinnedSet.has(def.key);
            const enabled = !disabledSet.has(def.key);
            const targetValue = effectiveDailyValue(def.key, customTargets);
            return (
              <div
                key={def.key}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] border"
                style={{
                  ...subtleRowStyle,
                  opacity: enabled ? 1 : 0.65,
                }}
              >
                <span
                  className="text-[13px] font-medium truncate min-w-0"
                  style={{ color: enabled ? 'var(--onSurface)' : 'var(--onSurfaceVariant)' }}
                  title={def.label}
                >
                  {def.label}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label
                    className="settings-input-shell inline-flex items-center justify-between w-24 px-2 py-1 rounded-[6px] border min-h-[38px] sm:min-h-[32px]"
                    style={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--outlineVariant)',
                    }}
                  >
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      value={targetValue}
                      onChange={e => updateMicroTarget(def.key, e.target.value)}
                      aria-label={`${def.label} target`}
                      className="w-full bg-transparent border-0 p-0 text-right text-sm font-semibold tabular-nums"
                      style={{ color: 'var(--onSurface)' }}
                    />
                    <span className="text-[11px] font-medium ml-1 shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>
                      {def.unit}
                    </span>
                  </label>

                  <button
                    type="button"
                    aria-label={pinned ? `Unpin ${def.label} from dashboard` : `Pin ${def.label} to dashboard`}
                    aria-pressed={pinned}
                    onClick={() => togglePin(def.key)}
                    title={pinned ? 'Pinned to dashboard' : 'Pin to dashboard'}
                    className="settings-focus inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-[6px] border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: pinned ? 'var(--secondaryContainer)' : 'var(--card)',
                      borderColor: pinned ? 'var(--citrus)' : 'var(--outlineVariant)',
                      color: pinned ? 'var(--primary)' : 'var(--onSurfaceVariant)',
                    }}
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <SettingsSwitch
                    checked={enabled}
                    onToggle={() => toggleEnabled(def.key)}
                    ariaLabel={`Enable ${def.label} tracking`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </SettingsCard>
    </div>
  );
};
