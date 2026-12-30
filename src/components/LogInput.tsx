import { lazy, Suspense, useMemo, useState } from 'react';
import { Send, Loader2, AlertCircle, ScanBarcode } from 'lucide-react';
import { ConfirmationMode, FoodEntry, type MealType } from '../types';
import { splitMealItems, type StoredAiSettings } from '../lib/ai';
import { inferMealType, MEAL_TYPES } from '../lib/mealType';
import { resolveFood } from '../lib/nutrition/resolve';
import { createResolvedEntry } from '../lib/nutrition/entry';
import type { NutritionResolution, ResolveContext } from '../lib/nutrition/types';
import { resolutionCache } from '../lib/db';
import { NutritionConfirm } from './NutritionConfirm';
import { CitrusIcon } from './decor';
import type { PersonalFoodProfile } from '../lib/preferences';

interface LogInputProps {
  onLog: (entry: FoodEntry) => void | Promise<void>;
  ai: StoredAiSettings & { foodProfile?: PersonalFoodProfile; confirmationMode?: ConfirmationMode };
  onProfileChange?: (profile: PersonalFoodProfile) => void;
}

// Lazy: keeps the ZXing decoder out of the initial bundle.
const BarcodeScanner = lazy(() =>
  import('./BarcodeScanner').then(m => ({ default: m.BarcodeScanner })),
);
type BarcodeTab = 'scan' | 'photo' | 'upload' | 'type';

interface PendingResolution {
  resolution: NutritionResolution;
  timestamp: number;
}

export const LogInput = ({ onLog, ai, onProfileChange }: LogInputProps) => {
  const [text, setText] = useState('');
  // Only an explicit click pins the meal; otherwise derive it at submit time so
  // a tab left open from the afternoon does not keep logging everything as a snack.
  const [mealOverride, setMealOverride] = useState<MealType | null>(null);
  const mealType = mealOverride ?? inferMealType(Date.now());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [barcodeTab, setBarcodeTab] = useState<BarcodeTab | null>(null);
  const [pending, setPending] = useState<PendingResolution[]>([]);

  const ctx = useMemo<ResolveContext>(() => ({
    geminiApiKey: ai.geminiApiKey,
    geminiModel: ai.geminiModel,
    groqApiKey: ai.groqApiKey,
    groqModel: ai.groqModel,
    aiProvider: ai.aiProvider,
    preferences: ai.foodProfile,
    cache: resolutionCache,
  }), [ai]);
  const hasAi = !!(ai.groqApiKey.trim() || ai.geminiApiKey.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isLoading) return;
    setError(null); setIsLoading(true);
    try {
      const segments = splitMealItems(text);
      if (segments.length === 0) throw new Error('Nothing to log.');
      const timestamp = Date.now();
      const entryMealType = mealOverride ?? inferMealType(timestamp);
      const settled = await Promise.allSettled(segments.map(segment => resolveFood(segment, ctx)));
      const entries: FoodEntry[] = [];
      const needsConfirm: PendingResolution[] = [];
      const failures: string[] = [];
      settled.forEach((result, index) => {
        if (result.status === 'rejected') {
          failures.push(`${segments[index]}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          return;
        }
        const resolution = result.value;
        const mode = ai.confirmationMode ?? 'smart';
        const needsReview =
          !resolution.selected ||
          resolution.unresolved ||
          (resolution.restrictionConflicts?.length ?? 0) > 0 ||
          mode === 'always' ||
          (mode === 'auto_estimates' ? resolution.confidence === 'ambiguous' : resolution.requiresConfirmation);
        if (!needsReview && resolution.selected) {
          entries.push(createResolvedEntry(resolution, resolution.selected, resolution.identification.original, entryMealType, timestamp));
        } else {
          needsConfirm.push({ resolution, timestamp });
        }
      });
      if (entries.length > 0) await Promise.all(entries.map(entry => onLog(entry)));
      if (needsConfirm.length > 0) setPending(prev => [...prev, ...needsConfirm]);
      if (failures.length > 0) setError(failures.join(' · '));
      else if (entries.length > 0 && needsConfirm.length === 0) setText('');
      else if (needsConfirm.length > 0) setText('');
      else setError('Could not resolve any food item.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse food');
    } finally { setIsLoading(false); }
  };

  const current = pending[0];

  return (
    <div className="w-full space-y-1.5">
      <form onSubmit={handleSubmit} className="relative w-full">
        <div className="flex items-center rounded-xl p-1.5" style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)' }}>
          <div className="pl-2.5 pr-1 flex items-center shrink-0" style={{ color: 'var(--accent)' }}>
            <CitrusIcon className="w-5 h-5" />
          </div>
          <input type="text" value={text} onChange={e => setText(e.target.value)} placeholder="What did you eat? “Coffee, toast” logs one meal, two items" disabled={isLoading} className="flex-1 min-w-0 bg-transparent border-none outline-none py-2.5 px-2.5 text-sm sm:text-base disabled:opacity-50" style={{ color: 'var(--onSurface)' }} />
          <button type="submit" disabled={isLoading || !text.trim()} className="mr-1 px-4 py-2.5 font-bold text-sm flex items-center gap-2 disabled:opacity-50 rounded-lg" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /><span className="hidden sm:inline">Researching</span></> : <><span className="hidden sm:inline">Add to log</span><Send className="w-4 h-4 sm:hidden" /></>}
          </button>
        </div>
      </form>
      <div className="flex items-center gap-1.5 px-1" role="group" aria-label="Meal type">
        <span className="text-[10px] uppercase tracking-[.12em] font-bold shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>Meal</span>
        {MEAL_TYPES.map(option => {
          const active = mealType === option.value;
          return (
            <button key={option.value} type="button" onClick={() => setMealOverride(option.value)} disabled={isLoading} aria-pressed={active}
              className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-bold rounded-md disabled:opacity-50"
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
      {error && <div className="flex items-start gap-2 text-xs px-2" style={{ color: 'var(--error)' }}><AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span className="break-all">{error}</span></div>}
      <div className="flex items-center gap-1.5 px-1">
        <button type="button" onClick={() => setBarcodeTab('scan')} disabled={isLoading}
          className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-bold rounded-md flex items-center gap-1.5 disabled:opacity-50"
          style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
          <ScanBarcode className="w-3.5 h-3.5" /> Scan barcode
        </button>
        <span className="text-[10px]" style={{ color: 'var(--onSurfaceVariant)' }}>Packaged food? Scan, photograph, upload or type its barcode instead of describing it.</span>
      </div>
      <p className="text-[10px] px-2" style={{ color: 'var(--onSurfaceVariant)' }}>Commas split items into separate entries in one meal. Tap a calorie value to adjust it.</p>
      {barcodeTab && (
        <Suspense fallback={null}>
          <BarcodeScanner
            key={barcodeTab}
            initialTab={barcodeTab}
            mealType={mealType}
            onLog={onLog}
            onClose={() => setBarcodeTab(null)}
          />
        </Suspense>
      )}
      {current && (
        <NutritionConfirm
          key={`${current.timestamp}-${current.resolution.identification.original}`}
          resolution={current.resolution}
          mealType={mealOverride ?? inferMealType(current.timestamp)}
          hasAi={hasAi}
          preferences={ai.foodProfile}
          onUpdatePreferences={onProfileChange}
          onConfirm={async entry => {
            await onLog(entry);
            setPending(prev => prev.slice(1));
          }}
          onCancel={() => setPending(prev => prev.slice(1))}
          onResolveText={async value => resolveFood(value, { ...ctx, cache: undefined })}
          onEstimateWithAi={async value => resolveFood(value || current.resolution.identification.original, { ...ctx, providers: [], cache: undefined })}
          onOpenBarcodeScanner={() => { setPending(prev => prev.slice(1)); setBarcodeTab('scan'); }}
        />
      )}
    </div>
  );
};
