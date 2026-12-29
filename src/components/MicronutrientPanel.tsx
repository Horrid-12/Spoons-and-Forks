import type { FoodEntry } from '../types';
import {
  dailyValuePercent,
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
}

const GROUP_LABEL: Record<MicronutrientGroup, string> = {
  vitamin: 'Vitamins',
  mineral: 'Minerals',
};

const GROUP_COLOR: Record<MicronutrientGroup, string> = {
  vitamin: 'var(--accent)',
  mineral: 'var(--primary)',
};

const MicroRow = ({ nutrientKey, amount, color }: { nutrientKey: MicronutrientKey; amount: number | undefined; color: string }) => {
  const def = MICRONUTRIENT_BY_KEY[nutrientKey];
  const known = amount !== undefined;
  const percent = known ? dailyValuePercent(nutrientKey, amount) : 0;
  return (
    <div
      title={known ? `${def.label}: ${formatMicronutrientAmount(amount)} ${def.unit} (${percent}% of ${def.dailyValue} ${def.unit} DV)` : `${def.label}: no data in logged foods`}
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

export const MicronutrientPanel = ({ entries }: MicronutrientPanelProps) => {
  const { totals } = sumMicronutrients(entries);
  const withData = entries.filter(e => e.micronutrients && Object.keys(e.micronutrients).length > 0).length;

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

      {(['vitamin', 'mineral'] as const).map(group => {
        const items = MICRONUTRIENT_DEFINITIONS.filter(d => d.group === group);
        return (
          <div key={group} className={group === 'vitamin' ? '' : 'mt-3 pt-3 border-t'} style={group === 'vitamin' ? undefined : { borderColor: 'var(--outlineVariant)' }}>
            <p className="text-[10px] uppercase tracking-[.14em] font-bold mb-2" style={{ color: 'var(--onSurfaceVariant)' }}>
              {GROUP_LABEL[group]}
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {items.map(def => (
                <MicroRow key={def.key} nutrientKey={def.key} amount={totals[def.key]} color={GROUP_COLOR[group]} />
              ))}
            </div>
          </div>
        );
      })}

      <p className="text-[9px] mt-3 leading-snug" style={{ color: 'var(--onSurfaceVariant)' }}>
        Percent of FDA Daily Value (adults &amp; children 4+). Missing data is never counted as zero.
      </p>
    </div>
  );
};
