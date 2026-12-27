import { useMemo, useState } from 'react';
import { Check, ExternalLink, Loader2, ScanBarcode, Search, Sparkles, X } from 'lucide-react';
import type { FoodEntry, MealType } from '../types';
import { resolutionChoices, rescaleResolved } from '../lib/nutrition/resolve';
import { createResolvedEntry } from '../lib/nutrition/entry';
import type { Confidence, NutritionResolution } from '../lib/nutrition/types';
import { formatNutrient } from '../lib/nutritionCalc';
import { MEAL_TYPES } from '../lib/mealType';
import { AnimatedModal } from './AnimatedModal';

interface NutritionConfirmProps {
  resolution: NutritionResolution;
  mealType: MealType;
  hasAi: boolean;
  onConfirm: (entry: FoodEntry) => void;
  onCancel: () => void;
  onResolveText: (text: string) => Promise<NutritionResolution>;
  onEstimateWithAi: (text?: string) => Promise<NutritionResolution>;
  onOpenBarcodeScanner?: () => void;
}

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  verified: 'Verified',
  strong: 'Strong match',
  estimated: 'Estimated',
  ambiguous: 'Needs confirmation',
};

const CONFIDENCE_COLOR: Record<Confidence, string> = {
  verified: 'var(--accent)',
  strong: 'var(--accent)',
  estimated: 'var(--citrus)',
  ambiguous: 'var(--error)',
};

const inputStyle = { background: 'var(--card)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' };

export const NutritionConfirm = ({ resolution, mealType, hasAi, onConfirm, onCancel, onResolveText, onEstimateWithAi, onOpenBarcodeScanner }: NutritionConfirmProps) => {
  const [current, setCurrent] = useState(resolution);
  const [chosenId, setChosenId] = useState<string>(() => resolution.selected?.candidateId ?? resolution.alternatives[0]?.candidateId ?? '');
  const [quantity, setQuantity] = useState(() => String(resolution.selected?.quantity ?? resolution.identification.quantity ?? 1));
  const [description, setDescription] = useState(resolution.identification.original);
  const [busy, setBusy] = useState<'lookup' | 'ai' | null>(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState({ calories: '', protein: '', carbs: '', fat: '' });
  const [meal, setMeal] = useState<MealType>(mealType);

  const choices = useMemo(() => resolutionChoices(current), [current]);
  const chosen = choices.find(c => c.candidateId === chosenId) ?? choices[0];
  const numericQuantity = Math.max(0, Number(quantity) || 0);
  const scaled = chosen && numericQuantity > 0 ? rescaleResolved(chosen, numericQuantity) : null;
  const id = current.identification;

  const applyResolution = (next: NutritionResolution) => {
    setCurrent(next);
    const nextChoices = resolutionChoices(next);
    setChosenId(next.selected?.candidateId ?? nextChoices[0]?.candidateId ?? '');
    setQuantity(String(next.selected?.quantity ?? next.identification.quantity ?? 1));
    setError('');
  };

  const handleLookup = async () => {
    if (!description.trim() || busy) return;
    setBusy('lookup'); setError('');
    try { applyResolution(await onResolveText(description)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Lookup failed'); }
    finally { setBusy(null); }
  };

  const handleAi = async () => {
    if (busy) return;
    setBusy('ai'); setError('');
    try {
      const next = await onEstimateWithAi(description.trim() || current.identification.original);
      applyResolution(next);
    } catch (e) { setError(e instanceof Error ? e.message : 'AI estimate failed'); }
    finally { setBusy(null); }
  };

  const handleConfirm = () => {
    if (scaled) {
      onConfirm(createResolvedEntry(current, scaled, description.trim() || scaled.foodName, meal));
      return;
    }
    const calories = Math.max(0, Number(manual.calories) || 0);
    if (!manual.calories.trim()) { setError('Enter calories or choose a match.'); return; }
    onConfirm({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      description: description.trim() || id.foodName,
      calories: Math.round(calories),
      protein: Math.max(0, Number(manual.protein) || 0),
      carbs: Math.max(0, Number(manual.carbs) || 0),
      fat: Math.max(0, Number(manual.fat) || 0),
      mealType: meal,
      sourceName: 'Entered by you',
      resolutionMethod: 'manual-entry',
    });
  };

  const e = scaled?.evidence ?? chosen?.evidence;
  const isEstimate = e ? (e.inferred || e.sourceType === 'ai-estimate' || e.sourceType === 'recipe-estimate') : false;
  const confidence = e?.confidence ?? 'ambiguous';

  return (
    <AnimatedModal isOpen className="max-w-lg animate-modal-enter" style={{ maxHeight: '90vh' }}>
      <div className="rounded-2xl overflow-y-auto shadow-2xl" style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)', maxHeight: '90vh' }}>
        <div className="flex items-start justify-between gap-3 px-4 pt-4">
          <div>
            <p className="text-[10px] uppercase tracking-[.16em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Confirm food</p>
            <p className="font-bold leading-snug mt-0.5">{id.foodName}</p>
            {id.entity && <p className="text-sm" style={{ color: 'var(--onSurfaceVariant)' }}>{id.entity}</p>}
          </div>
          <button type="button" onClick={onCancel} className="p-1.5 rounded-md" style={{ color: 'var(--onSurfaceVariant)' }} aria-label="Cancel"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-4 py-3 space-y-3">
          <div>
            <label className="text-[10px] uppercase tracking-[.14em] font-bold" htmlFor="confirm-desc" style={{ color: 'var(--onSurfaceVariant)' }}>Food description</label>
            <div className="flex gap-1.5 mt-1">
              <input id="confirm-desc" value={description} onChange={ev => setDescription(ev.target.value)} className="flex-1 min-w-0 px-2.5 py-2 rounded-lg text-sm outline-none" style={inputStyle} />
              <button type="button" onClick={handleLookup} disabled={busy !== null} className="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50" style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
                {busy === 'lookup' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Look up
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5" role="group" aria-label="Meal type">
            <span className="text-[10px] uppercase tracking-[.14em] font-bold shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>Meal</span>
            {MEAL_TYPES.map(option => {
              const active = meal === option.value;
              return (
                <button key={option.value} type="button" onClick={() => setMeal(option.value)} aria-pressed={active}
                  className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-bold rounded-md"
                  style={{
                    background: active ? 'var(--primary)' : 'transparent',
                    color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)',
                    border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}`,
                  }}>
                  {option.label}
                </button>
              );
            })}
          </div>

          {choices.length > 1 && (
            <div>
              <p className="text-[10px] uppercase tracking-[.14em] font-bold mb-1" style={{ color: 'var(--onSurfaceVariant)' }}>Other matches</p>
              <div className="space-y-1">
                {choices.map(c => (
                  <button key={c.candidateId} type="button" onClick={() => { setChosenId(c.candidateId); setQuantity(String(c.quantity)); }}
                    className="w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2"
                    style={{ border: `1px solid ${chosen?.candidateId === c.candidateId ? 'var(--primary)' : 'var(--outlineVariant)'}`, background: chosen?.candidateId === c.candidateId ? 'color-mix(in srgb, var(--primary), transparent 90%)' : 'transparent' }}>
                    <span className="min-w-0">
                      <span className="block font-semibold truncate">{c.foodName}</span>
                      <span className="block truncate" style={{ color: 'var(--onSurfaceVariant)' }}>{c.evidence.sourceName} · {c.evidence.confidence}</span>
                    </span>
                    <span className="font-bold tabular-nums shrink-0">{c.calories} kcal</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {scaled ? (
            <>
              <div className="flex items-end gap-2">
                <div>
                  <label className="text-[10px] uppercase tracking-[.14em] font-bold" htmlFor="confirm-qty" style={{ color: 'var(--onSurfaceVariant)' }}>
                    Quantity ({id.unit === 'unknown' ? 'servings' : id.unit})
                  </label>
                  <input id="confirm-qty" type="number" inputMode="decimal" min="0" step="any" value={quantity}
                    onChange={ev => setQuantity(ev.target.value)} className="w-28 px-2.5 py-2 rounded-lg text-sm tabular-nums outline-none mt-1" style={inputStyle} />
                </div>
                <p className="text-[11px] flex-1 leading-snug" style={{ color: 'var(--onSurfaceVariant)' }}>{scaled.servingDescription}</p>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                {([
                  [`${scaled.calories} kcal`, 'Calories'], [`${formatNutrient(scaled.protein)} g`, 'Protein'],
                  [`${formatNutrient(scaled.carbs)} g`, 'Carbs'], [`${formatNutrient(scaled.fat)} g`, 'Fat'],
                ] as [string, string][]).map(([v, l]) => (
                  <div key={l} className="rounded-lg py-1.5" style={{ background: 'color-mix(in srgb, var(--card), black 4%)', border: '1px solid var(--outlineVariant)' }}>
                    <div className="text-sm font-bold tabular-nums">{v}</div>
                    <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--onSurfaceVariant)' }}>{l}</div>
                  </div>
                ))}
              </div>
              <div className="text-[11px] space-y-1">
                <p>
                  <span className="font-bold" style={{ color: CONFIDENCE_COLOR[confidence] }}>{CONFIDENCE_LABEL[confidence]}</span>
                  {isEstimate ? ' — estimate, not published nutrition' : ' — published source'}
                </p>
                <p style={{ color: 'var(--onSurfaceVariant)' }}>
                  Source: {e?.sourceType === 'ai-estimate' ? 'AI estimate (no published source)' : e?.sourceName}
                  {e?.sourceUrl && <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 ml-1 underline" style={{ color: 'var(--accent)' }}>open <ExternalLink className="w-3 h-3" /></a>}
                </p>
                {e?.matchedFood && <p style={{ color: 'var(--onSurfaceVariant)' }}>Matched: {e.matchedFood}</p>}
                {e?.servingDescription && <p style={{ color: 'var(--onSurfaceVariant)' }}>Source serving: {e.servingDescription}</p>}
                {e?.publishedAt && <p style={{ color: 'var(--onSurfaceVariant)' }}>Published: {e.publishedAt}</p>}
                {e?.retrievedAt ? <p style={{ color: 'var(--onSurfaceVariant)' }}>Retrieved: {new Date(e.retrievedAt).toISOString().slice(0, 10)}</p> : null}
                {e?.aiAssisted && <p style={{ color: 'var(--citrus)' }}>Values extracted by AI web research; verify at the cited source.</p>}
                {current.warnings.slice(0, 4).map(w => <p key={w} style={{ color: 'var(--error)' }}>· {w}</p>)}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-xs" style={{ color: 'var(--error)' }}>No serving-compatible source value is available. Adjust quantity or correct the food, or enter values manually.</p>
              {current.warnings.slice(0, 4).map(w => <p key={w} className="text-[11px]" style={{ color: 'var(--onSurfaceVariant)' }}>· {w}</p>)}
              {id.unit !== 'unknown' && (
                <label className="text-[10px] uppercase tracking-[.14em] font-bold block" style={{ color: 'var(--onSurfaceVariant)' }}>
                  Quantity ({id.unit})
                  <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={ev => setQuantity(ev.target.value)} className="w-28 px-2.5 py-2 rounded-lg text-sm tabular-nums outline-none mt-1 block" style={inputStyle} />
                </label>
              )}
              <div className="grid grid-cols-4 gap-1.5">
                {([['calories', 'kCal'], ['protein', 'P g'], ['carbs', 'C g'], ['fat', 'F g']] as const).map(([key, label]) => (
                  <label key={key} className="text-[10px] uppercase tracking-wider font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>
                    {label}
                    <input type="number" inputMode="decimal" min="0" step="any" value={manual[key]}
                      onChange={ev => setManual({ ...manual, [key]: ev.target.value })}
                      className="w-full mt-1 px-2 py-1.5 rounded-lg text-sm tabular-nums outline-none" style={inputStyle} />
                  </label>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-xs" style={{ color: 'var(--error)' }}>{error}</p>}

          {onOpenBarcodeScanner && (
            <button type="button" onClick={onOpenBarcodeScanner} disabled={busy !== null}
              className="w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
              <ScanBarcode className="w-3.5 h-3.5" /> Didnt find what you were looking for? Try Barcode Scanner
            </button>
          )}

          {hasAi && (
            <button type="button" onClick={handleAi} disabled={busy !== null}
              className="w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
              {busy === 'ai' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {confidence === 'estimated' ? 'Accept AI estimate instead' : 'Use AI estimate'}
            </button>
          )}
        </div>

        <div className="flex gap-2 px-4 pb-4 sticky bottom-0" style={{ background: 'var(--card)' }}>
          <button type="button" onClick={onCancel} className="px-3 py-2.5 rounded-lg text-sm font-bold" style={{ border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }}>Cancel</button>
          <button type="button" onClick={handleConfirm} disabled={busy !== null}
            className="flex-1 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            <Check className="w-4 h-4" /> Add to {MEAL_TYPES.find(m => m.value === meal)?.label.toLowerCase() ?? 'log'}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
};
