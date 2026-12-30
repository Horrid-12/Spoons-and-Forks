import type { FoodEntry } from '../types';
import {
  dailyValuePercent,
  DEFAULT_PINNED_MICRONUTRIENTS,
  effectiveDailyValue,
  formatMicronutrientAmount,
  MICRONUTRIENT_BY_KEY,
  MICRONUTRIENT_DEFINITIONS,
  sumMicronutrients,
  type MicronutrientGroup,
  type MicronutrientKey,
} from '../lib/micronutrients';
import { CitrusIcon, CornerTicks, Ornament } from './decor';

interface MicronutrientPanelProps {
  entries: FoodEntry[];
  targets?: Partial<Record<MicronutrientKey, number>>;
  pinned?: MicronutrientKey[];
  disabled?: MicronutrientKey[];
}

const GROUP_LABEL: Record<MicronutrientGroup, string> = {
  vitamin: 'Vitamins',
  mineral: 'Minerals',
};

const GROUP_COLOR: Record<MicronutrientGroup, string> = {
  vitamin: 'var(--accent)',
  mineral: 'var(--primary)',
};

const MicroRow = ({
  nutrientKey,
  amount,
  color,
  customTargets,
}: {
  nutrientKey: MicronutrientKey;
  amount: number | undefined;
  color: string;
  customTargets?: Partial<Record<MicronutrientKey, number>>;
}) => {
  const def = MICRONUTRIENT_BY_KEY[nutrientKey];
  const target = effectiveDailyValue(nutrientKey, customTargets);
  const known = amount !== undefined;
  const percent = known ? dailyValuePercent(nutrientKey, amount, customTargets) : 0;
  return (
    <div
      title={
        known
          ? `${def.label}: ${formatMicronutrientAmount(amount)} ${def.unit} (${percent}% of ${target} ${def.unit} target)`
          : `${def.label}: no data in logged foods`
      }
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[10px] font-semibold truncate" style={{ color: known ? 'var(--onSurface)' : 'var(--onSurfaceVariant)' }}>
          {def.label}
        </span>
        <span className="text-[10px] font-bold tabular-nums shrink-0" style={{ color: known ? 'var(--onSurface)' : 'var(--onSurfaceVariant)' }}>
          {known ? `${formatMicronutrientAmount(amount)} ${def.unit} · ${percent}%` : '—'}
        </span>
      </div>
      <div className="h-1 w-full rounded-full overflow-hidden mt-1" style={{ background: 'color-mix(in srgb, var(--card), black 14%)' }}>
        {known && (
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, percent)}%`, background: color }} />
        )}
      </div>
    </div>
  );
};

export const MicronutrientPanel = ({
  entries,
  targets,
  pinned = DEFAULT_PINNED_MICRONUTRIENTS,
  disabled = [],
}: MicronutrientPanelProps) => {
  const { totals } = sumMicronutrients(entries);
  const withData = entries.filter(e => e.micronutrients && Object.keys(e.micronutrients).length > 0).length;
  const disabledSet = new Set<MicronutrientKey>(disabled);
  const pinnedItems = pinned
    .filter(k => !disabledSet.has(k) && MICRONUTRIENT_BY_KEY[k])
    .map(k => MICRONUTRIENT_BY_KEY[k]);
  const pinnedSet = new Set<MicronutrientKey>(pinnedItems.map(d => d.key));
  const hasCustomTargets = targets && Object.keys(targets).length > 0;

  const subtitle = entries.length === 0
    ? 'Log a food with published label data to see vitamins and minerals.'
    : withData === 0
      ? 'No micronutrient data on these entries yet.'
      : `Data from ${withData} of ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}.`;

  return (
    <div className="coastal-card p-4 relative">
      <CornerTicks />
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <p className="coastal-kicker mb-0.5 flex items-center gap-1.5">
            <Ornament className="w-2 h-2 shrink-0" style={{ color: 'var(--citrus)' }} />
            The small print
          </p>
          <p className="text-sm font-semibold leading-tight">Micronutrients</p>
          <p className="text-[10px] mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>{subtitle}</p>
        </div>
        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ color: 'var(--primary)', background: 'var(--secondaryContainer)' }}>
          <CitrusIcon className="w-[18px] h-[18px]" />
        </div>
      </div>

      {pinnedItems.length > 0 && (
        <div className="mb-3 pb-3 border-b" style={{ borderColor: 'var(--outlineVariant)' }}>
          <p className="text-xs font-semibold mb-2" style={{ color: 'var(--primary)' }}>
            Pinned
          </p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {pinnedItems.map(def => (
              <MicroRow
                key={def.key}
                nutrientKey={def.key}
                amount={totals[def.key]}
                color={GROUP_COLOR[def.group]}
                customTargets={targets}
              />
            ))}
          </div>
        </div>
      )}

      {(['vitamin', 'mineral'] as const).map((group, idx) => {
        const items = MICRONUTRIENT_DEFINITIONS.filter(
          d => d.group === group && !disabledSet.has(d.key) && !pinnedSet.has(d.key),
        );
        if (items.length === 0) return null;
        return (
          <div
            key={group}
            className={idx === 0 && pinnedItems.length === 0 ? '' : 'mt-3 pt-3 border-t'}
            style={idx === 0 && pinnedItems.length === 0 ? undefined : { borderColor: 'var(--outlineVariant)' }}
          >
            <p className="text-[10px] uppercase tracking-[.14em] font-bold mb-2" style={{ color: 'var(--onSurfaceVariant)' }}>
              {GROUP_LABEL[group]}
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {items.map(def => (
                <MicroRow
                  key={def.key}
                  nutrientKey={def.key}
                  amount={totals[def.key]}
                  color={GROUP_COLOR[group]}
                  customTargets={targets}
                />
              ))}
            </div>
          </div>
        );
      })}

      {pinnedItems.length === 0 && MICRONUTRIENT_DEFINITIONS.every(d => disabledSet.has(d.key)) && (
        <p className="text-xs py-2" style={{ color: 'var(--onSurfaceVariant)' }}>
          All micronutrients are hidden in Settings.
        </p>
      )}

      <p className="text-[9px] mt-3 leading-snug" style={{ color: 'var(--onSurfaceVariant)' }}>
        {hasCustomTargets
          ? 'Percent of your configured daily targets (defaults from FDA DV). Missing data is never counted as zero.'
          : 'Percent of FDA Daily Value (adults & children 4+). Missing data is never counted as zero.'}
      </p>
    </div>
  );
};
