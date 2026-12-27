import { useEffect, useState } from 'react';
import { Plus, Trash2, Pencil, Check, X } from 'lucide-react';
import {
  DIET_TYPES, INGREDIENT_UNITS, PORTION_SIZES, SPICE_LEVELS, SWEETNESS_LEVELS,
  normalizeFoodDefinition, type FoodDefinition, type FoodIngredient, type IngredientUnit,
  type PersonalFoodProfile,
} from '../lib/preferences';

interface Props {
  profile: PersonalFoodProfile;
  onChange: (profile: PersonalFoodProfile) => void;
}

const inputStyle = { background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' };
const labelStyle = { color: 'var(--onSurfaceVariant)' };
const subLabel = 'block text-[10px] uppercase tracking-[.14em] font-bold mb-1';
const field = 'w-full px-2.5 py-2 text-xs rounded-lg outline-none';

const parseList = (text: string): string[] => text.split(',').map(v => v.trim()).filter(Boolean);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

const CommaInput = ({ value, onChange, placeholder, className, style, ariaLabel }: {
  value: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
  className: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
}) => {
  const [text, setText] = useState(value.join(', '));
  // Keep raw text (including a trailing space) while typing; only resync when
  // the parsed list genuinely changes from outside.
  useEffect(() => {
    setText(prev => sameList(parseList(prev), value) ? prev : value.join(', '));
  }, [value]);
  return (
    <input
      value={text}
      onChange={e => { setText(e.target.value); onChange(parseList(e.target.value)); }}
      placeholder={placeholder}
      className={className}
      style={style}
      aria-label={ariaLabel}
    />
  );
};

const ListInput = ({ label, value, placeholder, onChange }: { label: string; value: string[]; placeholder: string; onChange: (items: string[]) => void }) => (
  <label className="block">
    <span className={`${subLabel}`} style={labelStyle}>{label}</span>
    <CommaInput value={value} onChange={onChange} placeholder={placeholder} className={field} style={inputStyle} />
  </label>
);

const emptyDraft = (): FoodDefinition => ({
  id: '',
  name: '',
  aliases: [],
  preparation: '',
  ingredients: [],
  servingDescription: '',
  notes: '',
  updatedAt: Date.now(),
});

const emptyIngredient = (): FoodIngredient => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name: '',
  quantity: undefined,
  unit: 'g',
});

export const DietaryPreferences = ({ profile, onChange }: Props) => {
  const [draft, setDraft] = useState<FoodDefinition | null>(null);
  const [draftError, setDraftError] = useState('');

  const patch = (next: Partial<PersonalFoodProfile>) => onChange({ ...profile, ...next, updatedAt: Date.now() });

  const startEdit = (definition?: FoodDefinition) => {
    setDraftError('');
    setDraft(definition ? { ...definition, ingredients: definition.ingredients.map(i => ({ ...i })), aliases: [...definition.aliases] } : emptyDraft());
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    const hasComposition = draft.ingredients.some(i => i.name.trim()) || draft.preparation.trim();
    if (!name) { setDraftError('Add a food name.'); return; }
    if (!hasComposition) { setDraftError('Add a preferred preparation or at least one ingredient.'); return; }
    const cleaned = normalizeFoodDefinition({
      ...draft,
      id: draft.id || crypto.randomUUID(),
      name,
      ingredients: draft.ingredients.filter(i => i.name.trim()),
      updatedAt: Date.now(),
    });
    const exists = profile.definitions.some(d => d.id === cleaned.id);
    const definitions = exists
      ? profile.definitions.map(d => d.id === cleaned.id ? cleaned : d)
      : [...profile.definitions, cleaned];
    patch({ definitions });
    setDraft(null);
    setDraftError('');
  };

  const removeDefinition = (id: string) => {
    patch({ definitions: profile.definitions.filter(d => d.id !== id) });
    if (draft?.id === id) setDraft(null);
  };

  const updateIngredient = (id: string, change: Partial<FoodIngredient>) => {
    if (!draft) return;
    setDraft({ ...draft, ingredients: draft.ingredients.map(i => i.id === id ? { ...i, ...change } : i) });
  };

  return (
    <div className="space-y-4">
      <div>
        <span className={`${subLabel}`} style={labelStyle}>Diet type</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {DIET_TYPES.map(diet => {
            const active = profile.dietType === diet.value;
            return (
              <button key={diet.value} type="button" aria-pressed={active}
                onClick={() => patch({ dietType: diet.value })}
                className="rounded-lg px-2.5 py-2 text-[11px] font-bold text-left"
                style={{
                  background: active ? 'var(--primary)' : 'var(--card)',
                  color: active ? 'var(--onPrimary)' : 'var(--onSurface)',
                  border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}`,
                }}>
                {diet.label}
              </button>
            );
          })}
        </div>
        {profile.dietType === 'custom' && (
          <input value={profile.customDiet} onChange={e => patch({ customDiet: e.target.value })}
            placeholder="Describe your custom diet (e.g. Jain, no root vegetables)"
            className={`${field} mt-1.5`} style={inputStyle} />
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <ListInput label="Allergies" value={profile.allergies} placeholder="peanut, shellfish" onChange={allergies => patch({ allergies })} />
        <ListInput label="Intolerances" value={profile.intolerances} placeholder="lactose, gluten" onChange={intolerances => patch({ intolerances })} />
        <ListInput label="Ingredients to avoid" value={profile.avoidIngredients} placeholder="mushroom, cilantro" onChange={avoidIngredients => patch({ avoidIngredients })} />
        <ListInput label="Other restrictions" value={profile.restrictions} placeholder="no beef, no alcohol" onChange={restrictions => patch({ restrictions })} />
      </div>
      <p className="text-[10px]" style={labelStyle}>Restrictions are treated as hard warnings and always require your confirmation.</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <ListInput label="Preferred cooking methods" value={profile.cookingMethods} placeholder="grilled, steamed, air-fried" onChange={cookingMethods => patch({ cookingMethods })} />
        <label className="block">
          <span className={subLabel} style={labelStyle}>Milk preference</span>
          <input value={profile.milkPreference} onChange={e => patch({ milkPreference: e.target.value })}
            placeholder="Toned milk, oat milk, skim milk" className={field} style={inputStyle} />
        </label>
        <label className="block">
          <span className={subLabel} style={labelStyle}>Spice preference</span>
          <select value={profile.spice} onChange={e => patch({ spice: e.target.value as PersonalFoodProfile['spice'] })}
            className={field} style={inputStyle}>
            {SPICE_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={subLabel} style={labelStyle}>Sweetness preference</span>
          <select value={profile.sweetness} onChange={e => patch({ sweetness: e.target.value as PersonalFoodProfile['sweetness'] })}
            className={field} style={inputStyle}>
            {SWEETNESS_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
      </div>
      <label className="block">
        <span className={subLabel} style={labelStyle}>Other preparation preferences</span>
        <textarea value={profile.otherPreferences} onChange={e => patch({ otherPreferences: e.target.value })}
          rows={2} placeholder="e.g. less oil, no onion-garlic, extra crisp" className={field} style={inputStyle} />
      </label>

      <div>
        <span className={`${subLabel}`} style={labelStyle}>Portion defaults</span>
        <div className="grid grid-cols-3 gap-1.5">
          {PORTION_SIZES.map(size => {
            const active = profile.portionSize === size;
            return (
              <button key={size} type="button" aria-pressed={active} onClick={() => patch({ portionSize: size })}
                className="rounded-lg px-2.5 py-2 text-[11px] font-bold capitalize"
                style={{
                  background: active ? 'var(--primary)' : 'var(--card)',
                  color: active ? 'var(--onPrimary)' : 'var(--onSurface)',
                  border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}`,
                }}>
                {size}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] mt-1" style={labelStyle}>Per-food serving sizes and quantities live in your personal food definitions below.</p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={`${subLabel} mb-0`} style={labelStyle}>Personal food definitions</span>
          <button type="button" onClick={() => startEdit()} className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg"
            style={{ border: '1px solid var(--outlineVariant)', color: 'var(--accent)' }}>
            <Plus className="w-3 h-3" /> Add food
          </button>
        </div>
        <label className="flex items-center gap-2 text-[11px]" style={labelStyle}>
          <input type="checkbox" checked={profile.suggestionsEnabled}
            onChange={e => patch({ suggestionsEnabled: e.target.checked })} />
          Offer to save repeated corrections as my usual preparation
        </label>

        {profile.definitions.length === 0 && !draft && (
          <p className="text-[11px] rounded-xl p-3" style={{ ...labelStyle, border: '1px dashed var(--outlineVariant)' }}>
            No personal foods yet. Add how you usually make “Coffee”, “Salad” or “Sandwich” and short entries will use your own defaults.
          </p>
        )}

        {profile.definitions.map(definition => (
          <div key={definition.id} className="rounded-xl p-3 flex items-start justify-between gap-2"
            style={{ background: 'var(--card)', border: '1px solid var(--outlineVariant)' }}>
            <div className="min-w-0">
              <p className="text-xs font-bold">{definition.name}</p>
              {definition.aliases.length > 0 && <p className="text-[10px]" style={labelStyle}>Also: {definition.aliases.join(', ')}</p>}
              {definition.preparation && <p className="text-[11px] mt-0.5">Preparation: {definition.preparation}</p>}
              {definition.ingredients.length > 0 && (
                <p className="text-[11px]" style={labelStyle}>
                  {definition.ingredients.map(i => `${i.quantity !== undefined ? `${i.quantity} ${i.unit} ` : ''}${i.name}`).join(' · ')}
                </p>
              )}
              {definition.servingDescription && <p className="text-[10px]" style={labelStyle}>Serving: {definition.servingDescription}</p>}
              {definition.notes && <p className="text-[10px]" style={labelStyle}>{definition.notes}</p>}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button type="button" onClick={() => startEdit(definition)} aria-label={`Edit ${definition.name}`} className="p-1.5 rounded-md" style={{ color: 'var(--onSurfaceVariant)' }}><Pencil className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => removeDefinition(definition.id)} aria-label={`Remove ${definition.name}`} className="p-1.5 rounded-md" style={{ color: 'var(--error)' }}><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        ))}

        {draft && (
          <div className="rounded-xl p-3 space-y-2.5" style={{ background: 'var(--card)', border: '1px solid var(--primary)' }}>
            <p className="text-xs font-bold">{draft.id ? 'Edit food definition' : 'New food definition'}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className={subLabel} style={labelStyle}>Food name</span>
                <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Coffee" className={field} style={inputStyle} />
              </label>
              <label className="block">
                <span className={subLabel} style={labelStyle}>Aliases (comma separated)</span>
                <CommaInput value={draft.aliases} onChange={aliases => setDraft({ ...draft, aliases })}
                  placeholder="filter coffee, kafi" className={field} style={inputStyle} ariaLabel="Aliases" />
              </label>
              <label className="block">
                <span className={subLabel} style={labelStyle}>Preferred preparation</span>
                <input value={draft.preparation} onChange={e => setDraft({ ...draft, preparation: e.target.value })}
                  placeholder="Latte / black coffee / with milk" className={field} style={inputStyle} />
              </label>
              <label className="block">
                <span className={subLabel} style={labelStyle}>Default serving</span>
                <input value={draft.servingDescription} onChange={e => setDraft({ ...draft, servingDescription: e.target.value })}
                  placeholder="1 cup (240 ml)" className={field} style={inputStyle} />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={`${subLabel} mb-0`} style={labelStyle}>Ingredients</span>
                <button type="button" onClick={() => setDraft({ ...draft, ingredients: [...draft.ingredients, emptyIngredient()] })}
                  className="inline-flex items-center gap-1 text-[10px] font-bold" style={{ color: 'var(--accent)' }}>
                  <Plus className="w-3 h-3" /> Add ingredient
                </button>
              </div>
              {draft.ingredients.length === 0 && (
                <p className="text-[10px]" style={labelStyle}>No ingredients? The preferred preparation will be looked up using the normal nutrition pipeline.</p>
              )}
              <div className="space-y-1.5">
                {draft.ingredients.map(ingredient => (
                  <div key={ingredient.id} className="grid grid-cols-[1fr_4.5rem_4.5rem_1.75rem] gap-1.5 items-center">
                    <input value={ingredient.name} onChange={e => updateIngredient(ingredient.id, { name: e.target.value })}
                      placeholder="Milk" className={`${field} px-2 py-1.5`} style={inputStyle} aria-label="Ingredient name" />
                    <input type="number" min="0" step="any" value={ingredient.quantity ?? ''}
                      onChange={e => updateIngredient(ingredient.id, { quantity: e.target.value === '' ? undefined : Number(e.target.value) })}
                      placeholder="qty" className={`${field} px-2 py-1.5 tabular-nums`} style={inputStyle} aria-label="Ingredient quantity" />
                    <select value={ingredient.unit} onChange={e => updateIngredient(ingredient.id, { unit: e.target.value as IngredientUnit })}
                      className={`${field} px-1.5 py-1.5`} style={inputStyle} aria-label="Ingredient unit">
                      {INGREDIENT_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                    </select>
                    <button type="button" onClick={() => setDraft({ ...draft, ingredients: draft.ingredients.filter(i => i.id !== ingredient.id) })}
                      aria-label="Remove ingredient" className="p-1" style={{ color: 'var(--error)' }}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="block">
              <span className={subLabel} style={labelStyle}>Preparation notes (optional)</span>
              <input value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Less sugar, extra froth" className={field} style={inputStyle} />
            </label>

            {draftError && <p className="text-[11px]" style={{ color: 'var(--error)' }}>{draftError}</p>}
            <div className="flex gap-1.5">
              <button type="button" onClick={saveDraft} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold"
                style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
                <Check className="w-3 h-3" /> Save food
              </button>
              <button type="button" onClick={() => { setDraft(null); setDraftError(''); }} className="px-3 py-1.5 rounded-lg text-[11px]"
                style={{ border: '1px solid var(--outlineVariant)', color: 'var(--onSurfaceVariant)' }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
