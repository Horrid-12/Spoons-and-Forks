import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { formatNutrient } from '../lib/nutritionCalc';

export type EditableMacroKey = 'calories' | 'protein' | 'carbs' | 'fat';

interface EditableMacroCardsProps {
  values: Record<EditableMacroKey, number>;
  onChange: (key: EditableMacroKey, value: number) => void;
}

const FIELDS: { key: EditableMacroKey; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
];

export const EditableMacroCards = ({ values, onChange }: EditableMacroCardsProps) => {
  const [editing, setEditing] = useState<EditableMacroKey | null>(null);
  const [draft, setDraft] = useState('');

  const startEdit = (key: EditableMacroKey) => {
    setEditing(key);
    setDraft(formatNutrient(values[key]));
  };

  const commit = (key: EditableMacroKey) => {
    const raw = draft.trim();
    const parsed = Number(raw);
    if (raw !== '' && Number.isFinite(parsed) && parsed >= 0) {
      onChange(key, Math.round(parsed * 10) / 10);
    }
    setEditing(null);
  };

  return (
    <div className="grid grid-cols-4 gap-2 text-center">
      {FIELDS.map(({ key, label, unit }) => (
        <button
          key={key}
          type="button"
          onClick={() => editing !== key && startEdit(key)}
          className="rounded-lg py-1.5 group"
          style={{
            background: 'color-mix(in srgb, var(--card), black 4%)',
            border: `1px solid ${editing === key ? 'var(--accent)' : 'var(--outlineVariant)'}`,
          }}
          aria-label={`Edit ${label}`}
          title={`Edit ${label}`}
        >
          {editing === key ? (
            <span className="flex items-center justify-center gap-0.5 px-1">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                autoFocus
                value={draft}
                onChange={ev => setDraft(ev.target.value)}
                onBlur={() => commit(key)}
                onKeyDown={ev => {
                  if (ev.key === 'Enter') { ev.preventDefault(); commit(key); }
                  if (ev.key === 'Escape') { ev.preventDefault(); setEditing(null); }
                }}
                className="w-full min-w-0 bg-transparent text-sm font-bold tabular-nums text-center outline-none"
                style={{ color: 'var(--onSurface)' }}
                aria-label={label}
              />
              <span className="text-xs font-bold shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>{unit}</span>
            </span>
          ) : (
            <span className="text-sm font-bold tabular-nums inline-flex items-center gap-1">
              {formatNutrient(values[key])} {unit}
              <Pencil className="w-2.5 h-2.5 opacity-30 group-hover:opacity-70 transition-opacity" />
            </span>
          )}
          <span className="block text-[9px] uppercase tracking-wider" style={{ color: 'var(--onSurfaceVariant)' }}>{label}</span>
        </button>
      ))}
    </div>
  );
};
