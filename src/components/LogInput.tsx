import { lazy, Suspense, useState } from 'react';
import { Send, Loader2, AlertCircle, ScanBarcode } from 'lucide-react';
import { FoodEntry, type MealType } from '../types';
import { parseFoodWithAI, type StoredAiSettings } from '../lib/ai';
import { createMealEntries } from '../lib/meal';
import { inferMealType, MEAL_TYPES } from '../lib/mealType';
import { CitrusIcon } from './decor';

interface LogInputProps { onLog: (entry: FoodEntry) => void | Promise<void>; ai: StoredAiSettings }

// Lazy: keeps the ZXing decoder out of the initial bundle.
const BarcodeScanner = lazy(() =>
  import('./BarcodeScanner').then(m => ({ default: m.BarcodeScanner })),
);
type BarcodeTab = 'scan' | 'photo' | 'upload' | 'type';

export const LogInput = ({ onLog, ai }: LogInputProps) => {
  const [text, setText] = useState('');
  const [mealType, setMealType] = useState<MealType>(() => inferMealType(Date.now()));
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [barcodeTab, setBarcodeTab] = useState<BarcodeTab | null>(null);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isLoading) return;
    setError(null); setIsLoading(true);
    try {
      const items = await parseFoodWithAI(text, ai);
      const entries = createMealEntries(items, Date.now(), mealType);
      await Promise.all(entries.map(entry => onLog(entry)));
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse food');
    } finally { setIsLoading(false); }
  };

  return (
    <div className="w-full space-y-1.5">
      <form onSubmit={handleSubmit} className="relative w-full">
        <div className="flex items-center rounded-xl p-1.5" style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)' }}>
          <div className="pl-2.5 pr-1 flex items-center shrink-0" style={{ color: 'var(--accent)' }}>
            <CitrusIcon className="w-5 h-5" />
          </div>
          <input type="text" value={text} onChange={e => setText(e.target.value)} placeholder="What did you eat? “Coffee, toast” logs one meal, two items" disabled={isLoading} className="flex-1 min-w-0 bg-transparent border-none outline-none py-2.5 px-2.5 text-sm sm:text-base disabled:opacity-50" style={{ color: 'var(--onSurface)' }} />
          <button type="submit" disabled={isLoading || !text.trim()} className="mr-1 px-4 py-2.5 font-bold text-sm flex items-center gap-2 disabled:opacity-50 rounded-lg" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /><span className="hidden sm:inline">Estimating</span></> : <><span className="hidden sm:inline">Add to log</span><Send className="w-4 h-4 sm:hidden" /></>}
          </button>
        </div>
      </form>
      <div className="flex items-center gap-1.5 px-1" role="group" aria-label="Meal type">
        <span className="text-[10px] uppercase tracking-[.12em] font-bold shrink-0" style={{ color: 'var(--onSurfaceVariant)' }}>Meal</span>
        {MEAL_TYPES.map(option => {
          const active = mealType === option.value;
          return (
            <button key={option.value} type="button" onClick={() => setMealType(option.value)} disabled={isLoading} aria-pressed={active}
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
    </div>
  );
};
