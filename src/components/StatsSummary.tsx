import { useMemo } from 'react';
import type { FoodEntry, MacroTargets } from '../types';
import { computeStats } from '../lib/stats';
import { CheckerStrip, OliveSprig, Ornament } from './decor';

interface StatsSummaryProps {
  entries: FoodEntry[];
  targets: MacroTargets;
  dayStartHour: number;
}

const formatNumber = (value: number) => Math.round(value).toLocaleString();

interface MetricProps {
  label: string;
  value: string;
  detail: string;
}

const Metric = ({ label, value, detail }: MetricProps) => (
  <div className="rounded-xl px-2.5 py-2" style={{ background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)' }}>
    <p className="text-[9px] uppercase tracking-[.14em] font-bold leading-none mb-1" style={{ color: 'var(--onSurfaceVariant)' }}>{label}</p>
    <p className="text-lg font-bold leading-tight tabular-nums" style={{ color: 'var(--onBackground)' }}>{value}</p>
    <p className="text-[10px] leading-snug" style={{ color: 'var(--onSurfaceVariant)' }}>{detail}</p>
  </div>
);

/**
 * Compact seven-day roll-up for the sidebar. Replaces the static kitchen
 * notes with live figures, using the same rules as the Statistics view:
 * averages only count completed, logged days.
 */
export const StatsSummary = ({ entries, targets, dayStartHour }: StatsSummaryProps) => {
  const stats = useMemo(
    () => computeStats(entries, targets, dayStartHour, '7d'),
    [entries, targets, dayStartHour],
  );

  const completeDays = stats.days.filter(day => day.logged && day.day !== stats.todayKey);
  const hasCompleteDays = completeDays.length > 0;
  const hitRate = hasCompleteDays
    ? Math.round((stats.calories.withinTargetDays / completeDays.length) * 100)
    : null;

  const { currentStreak, longestStreak } = stats.consistency;
  const { totalMeals, activeDays } = stats.overview;

  return (
    <div className="coastal-card p-4 relative overflow-hidden">
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div>
          <p className="coastal-kicker mb-0.5 flex items-center gap-1.5">
            <Ornament className="w-2 h-2" style={{ color: 'var(--citrus)' }} />
            The weekly ledger
          </p>
          <p className="display-font text-base font-semibold leading-tight" style={{ color: 'var(--onBackground)' }}>
            At a glance
          </p>
        </div>
        <OliveSprig className="w-12 h-6 shrink-0 mt-1" style={{ color: 'var(--onBackground)' }} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Avg calories"
          value={hasCompleteDays ? formatNumber(stats.calories.avg) : '—'}
          detail={hasCompleteDays ? `of ${formatNumber(targets.calories)} target` : 'no completed days'}
        />
        <Metric
          label="Target hit"
          value={hitRate === null ? '—' : `${hitRate}%`}
          detail={hitRate === null ? 'no completed days' : `${stats.calories.withinTargetDays} of ${completeDays.length} days`}
        />
        <Metric
          label="Streak"
          value={currentStreak > 0 ? `${currentStreak}d` : '—'}
          detail={longestStreak > 0 ? `best ${longestStreak}d this week` : 'no streak yet'}
        />
        <Metric
          label="Meals"
          value={formatNumber(totalMeals)}
          detail={`${activeDays} of 7 days logged`}
        />
      </div>

      <div className="flex items-center gap-2 mt-3">
        <CheckerStrip className="h-[5px] w-16 rounded-full opacity-60" style={{ backgroundSize: '8px 8px' }} />
        <p className="text-[10px] leading-snug italic" style={{ color: 'var(--onSurfaceVariant)' }}>
          Last 7 days. Averages use completed, logged days only.
        </p>
      </div>
    </div>
  );
};
