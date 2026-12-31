import { useMemo, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type { FoodEntry, MealType } from '../types';
import type { BarcodeProduct, NutritionBasis } from '../lib/barcode';
import { scaleNutrition, servingsForGrams, formatNutrient } from '../lib/nutritionCalc';
import { extractMicronutrients, formatMicronutrientAmount, MICRONUTRIENT_DEFINITIONS } from '../lib/micronutrients';
import { MEAL_TYPES } from '../lib/mealType';
import { EditableMacroCards, type EditableMacroKey } from './EditableMacroCards';

interface ProductConfirmProps {
  product: BarcodeProduct;
  mealType: MealType;
  onConfirm: (entry: FoodEntry) => void | Promise<void>;
  onScanAnother: () => void;
}

const BASIS_LABEL: Record<NutritionBasis, string> = {
  '100g': 'per 100 g',
  '100ml': 'per 100 ml',
  serving: 'per serving',
};

export const ProductConfirm = ({ product, mealType, onConfirm, onScanAnother }: ProductConfirmProps) => {
  const [basis, setBasis] = useState<NutritionBasis>(product.nutritionBasis);
  const [amount, setAmount] = useState<string>(() =>
    product.nutritionBasis === 'serving' ? '1' : String(product.servingSizeGrams ?? 100),
  );
  const [saving, setSaving] = useState(false);
  const [macroOverrides, setMacroOverrides] = useState<Partial<Record<EditableMacroKey, number>>>({});

  const sourceValues = basis === 'serving' && product.servingNutrition ? product.servingNutrition : product.nutrition;
  const numericAmount = Math.max(0, Number(amount) || 0);
  const scaledValues = useMemo(
    () => scaleNutrition(sourceValues, basis, numericAmount),
    [sourceValues, basis, numericAmount],
  );
  const values = useMemo(() => ({
    ...scaledValues,
    calories: macroOverrides.calories ?? scaledValues.calories,
    protein: macroOverrides.protein ?? scaledValues.protein,
    carbohydrates: macroOverrides.carbs ?? scaledValues.carbohydrates,
    fat: macroOverrides.fat ?? scaledValues.fat,
  }), [scaledValues, macroOverrides]);

  const switchBasis = (next: NutritionBasis) => {
    if (next === basis) return;
    // Convert the entered quantity so a grams amount becomes a serving count (and back).
    if (next === 'serving' && basis !== 'serving') {
      const servings = servingsForGrams(numericAmount, product.servingSizeGrams);
      setAmount(servings !== undefined ? String(servings) : '1');
    } else if (basis === 'serving' && product.servingSizeGrams) {
      setAmount(String(Math.round(numericAmount * product.servingSizeGrams * 10) / 10));
    }
    setBasis(next);
    setMacroOverrides({});
  };

  const canServing = basis === 'serving' || !!product.servingNutrition || product.nutritionBasis === 'serving';
  const unit = basis === 'serving' ? 'servings' : basis === '100ml' ? 'ml' : 'g';

  const handleConfirm = async () => {
    if (saving) return;
    setSaving(true);
    const description = product.brand ? `${product.brand} ${product.name}` : product.name;
    const micronutrients = extractMicronutrients(values);
    await onConfirm({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      description,
      calories: values.calories ?? 0,
      protein: values.protein ?? 0,
      carbs: values.carbohydrates ?? 0,
      fat: values.fat ?? 0,
      mealType,
      ...(Object.keys(micronutrients).length > 0 ? { micronutrients } : {}),
      barcode: product.barcode,
      nutritionSource: product.source,
      nutritionBasis: basis,
      consumedAmount: numericAmount,
    });
  };

  const rows: [string, number | undefined][] = [
    ['Calories', values.calories],
    ['Protein', values.protein],
    ['Carbs', values.carbohydrates],
    ['Fat', values.fat],
    ['Fiber', values.fiber],
    ['Sugars', values.sugars],
    ['Sodium', values.sodium],
  ];
  const microRows = MICRONUTRIENT_DEFINITIONS.filter(d => d.key !== 'sodium' && values[d.key] !== undefined);

  return (
    <div className="w-full space-y-3 overflow-y-auto px-4 py-4" style={{ color: 'var(--onSurface)' }}>
      <div className="flex gap-3">
        {product.imageUrl ? (
          <img src={product.imageUrl} alt="" className="w-20 h-20 object-contain rounded-lg shrink-0" style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)' }} />
        ) : (
          <div className="w-20 h-20 rounded-lg shrink-0 flex items-center justify-center text-[10px] uppercase tracking-wider" style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurfaceVariant)' }}>No image</div>
        )}
        <div className="min-w-0">
          <p className="font-bold leading-snug">{product.name}</p>
          {product.brand && <p className="text-sm" style={{ color: 'var(--onSurfaceVariant)' }}>{product.brand}</p>}
          <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>{product.barcode}</p>
          {product.servingSize && <p className="text-[11px]" style={{ color: 'var(--onSurfaceVariant)' }}>Serving: {product.servingSize}</p>}
          {product.quantity && <p className="text-[11px]" style={{ color: 'var(--onSurfaceVariant)' }}>Pack: {product.quantity}</p>}
        </div>
      </div>

      <div>
        <p className="text-[10px] uppercase tracking-[.14em] font-bold mb-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>
          Label values · {BASIS_LABEL[basis]}
        </p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, v]) => (
            <div key={label} className="flex justify-between tabular-nums">
              <span style={{ color: 'var(--onSurfaceVariant)' }}>{label}</span>
              <span className="font-semibold">{formatNutrient(v)}{label === 'Calories' && v !== undefined ? ' kcal' : ''}</span>
            </div>
          ))}
        </div>
        <p className="text-[10px] mt-1" style={{ color: 'var(--onSurfaceVariant)' }}>
          “—” means the source has no value; it is not logged as a real zero-guess beyond the entry total.
          {product.nutriScore && <> · Nutri-Score {product.nutriScore}</>}
        </p>
        {microRows.length > 0 && (
          <details className="mt-2">
            <summary className="text-[11px] font-bold cursor-pointer" style={{ color: 'var(--accent)' }}>
              Vitamins &amp; minerals ({microRows.length})
            </summary>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs mt-1.5">
              {microRows.map(d => (
                <div key={d.key} className="flex justify-between tabular-nums">
                  <span style={{ color: 'var(--onSurfaceVariant)' }}>{d.label}</span>
                  <span className="font-semibold">{formatMicronutrientAmount(values[d.key] ?? 0)} {d.unit}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      {canServing && (
        <div className="flex gap-1.5" role="group" aria-label="Nutrition basis">
          {(['100g', '100ml', 'serving'] as NutritionBasis[])
            .filter(b => b === product.nutritionBasis || (b === 'serving' && product.servingNutrition) || b === basis)
            .map(b => (
              <button key={b} type="button" onClick={() => switchBasis(b)} aria-pressed={basis === b}
                className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-bold rounded-md"
                style={{ background: basis === b ? 'var(--primary)' : 'transparent', color: basis === b ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)', border: `1px solid ${basis === b ? 'var(--primary)' : 'var(--outlineVariant)'}` }}>
                {BASIS_LABEL[b]}
              </button>
            ))}
        </div>
      )}

      <div>
        <label className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }} htmlFor="consumed-amount">
          You ate ({unit})
        </label>
        <div className="flex items-center gap-2 mt-1">
          <input id="consumed-amount" type="number" inputMode="decimal" min="0" step="any" value={amount}
            onChange={e => { setAmount(e.target.value); setMacroOverrides({}); }}
            className="w-28 px-2.5 py-2 rounded-lg text-sm tabular-nums outline-none"
            style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }} />
          {product.servingSizeGrams && basis !== 'serving' && (
            <button type="button" onClick={() => setAmount(String(product.servingSizeGrams))}
              className="px-2.5 py-1.5 text-[11px] font-bold rounded-md"
              style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
              1 serving · {product.servingSizeGrams}{basis === '100ml' ? ' ml' : ' g'}
            </button>
          )}
          <span className="text-[11px]" style={{ color: 'var(--onSurfaceVariant)' }}>{MEAL_TYPES.find(m => m.value === mealType)?.label}</span>
        </div>
        <div className="mt-2">
          <EditableMacroCards
            values={{ calories: values.calories ?? 0, protein: values.protein ?? 0, carbs: values.carbohydrates ?? 0, fat: values.fat ?? 0 }}
            onChange={(key, value) => setMacroOverrides(prev => ({ ...prev, [key]: value }))}
          />
        </div>
      </div>

      {product.ingredients && (
        <details>
          <summary className="text-[11px] font-bold cursor-pointer" style={{ color: 'var(--accent)' }}>Ingredients</summary>
          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--onSurfaceVariant)' }}>{product.ingredients}</p>
        </details>
      )}

      <p className="text-[10px]" style={{ color: 'var(--onSurfaceVariant)' }}>
        Source: {product.source === 'openfoodfacts' ? 'Open Food Facts (ODbL)' : 'Entered by you'}
      </p>

      <div className="flex gap-2 sticky bottom-0 pb-1 pt-2" style={{ background: 'var(--card)' }}>
        <button type="button" onClick={onScanAnother} className="px-3 py-2.5 rounded-lg text-sm font-bold flex items-center gap-1.5"
          style={{ border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }}>
          <RotateCcw className="w-4 h-4" /> Scan another
        </button>
        <button type="button" onClick={handleConfirm} disabled={saving}
          className="flex-1 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
          style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
          <Check className="w-4 h-4" /> Add to log
        </button>
      </div>
    </div>
  );
};
