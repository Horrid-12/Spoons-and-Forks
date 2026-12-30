import { useEffect, useState } from 'react';
import { Pencil, Plus, ShieldCheck, Trash2, Check, X } from 'lucide-react';
import {
  DIET_TYPES,
  INGREDIENT_UNITS,
  PORTION_SIZES,
  SPICE_LEVELS,
  SWEETNESS_LEVELS,
  normalizeFoodDefinition,
  type FoodDefinition,
  type FoodIngredient,
  type IngredientUnit,
  type PersonalFoodProfile,
} from '../../lib/preferences';
import { SettingsCard, SettingsSwitch, plainInputClass, inputShellStyle, subtleRowStyle } from './shared';

interface FoodProfileSettingsProps {
  profile: PersonalFoodProfile;
  onChange: (profile: PersonalFoodProfile) => void;
}

const parseList = (text: string): string[] => text.split(',').map(v => v.trim()).filter(Boolean);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

const CommaInput = ({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  surface = 'lowest',
}: {
  id?: string;
  value: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
  ariaLabel?: string;
  surface?: 'lowest' | 'card';
}) => {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => {
    setText(prev => (sameList(parseList(prev), value) ? prev : value.join(', ')));
  }, [value]);
  return (
    <input
      id={id}
      type="text"
      value={text}
      onChange={e => {
        setText(e.target.value);
        onChange(parseList(e.target.value));
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={plainInputClass}
      style={{
        ...inputShellStyle,
        backgroundColor: surface === 'card' ? 'var(--card)' : 'var(--surfaceContainerLowest)',
      }}
    />
  );
};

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

export const FoodProfileSettings = ({ profile, onChange }: FoodProfileSettingsProps) => {
  const [draft, setDraft] = useState<FoodDefinition | null>(null);
  const [draftError, setDraftError] = useState('');

  const patch = (next: Partial<PersonalFoodProfile>) =>
    onChange({ ...profile, ...next, updatedAt: Date.now() });

  const startEdit = (definition?: FoodDefinition) => {
    setDraftError('');
    setDraft(
      definition
        ? {
            ...definition,
            ingredients: definition.ingredients.map(i => ({ ...i })),
            aliases: [...definition.aliases],
          }
        : emptyDraft(),
    );
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    const hasComposition = draft.ingredients.some(i => i.name.trim()) || draft.preparation.trim();
    if (!name) {
      setDraftError('Add a food name.');
      return;
    }
    if (!hasComposition) {
      setDraftError('Add a preferred preparation or at least one ingredient.');
      return;
    }
    const cleaned = normalizeFoodDefinition({
      ...draft,
      id: draft.id || crypto.randomUUID(),
      name,
      ingredients: draft.ingredients.filter(i => i.name.trim()),
      updatedAt: Date.now(),
    });
    const exists = profile.definitions.some(d => d.id === cleaned.id);
    const definitions = exists
      ? profile.definitions.map(d => (d.id === cleaned.id ? cleaned : d))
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
    setDraft({
      ...draft,
      ingredients: draft.ingredients.map(i => (i.id === id ? { ...i, ...change } : i)),
    });
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <SettingsCard
        id="food-diet-heading"
        title="Diet Type & Restrictions"
        subtitle="Hard dietary boundaries"
      >
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
            Diet pattern
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Diet type">
            {DIET_TYPES.map(diet => {
              const active = profile.dietType === diet.value;
              return (
                <button
                  key={diet.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ dietType: diet.value })}
                  className="settings-focus rounded-[6px] border px-3 py-2 text-xs font-semibold text-left transition-colors cursor-pointer min-h-[40px] sm:min-h-[36px]"
                  style={{
                    backgroundColor: active ? 'var(--primaryContainer)' : 'var(--surfaceContainerLow)',
                    borderColor: active ? 'var(--primary)' : 'var(--outlineVariant)',
                    color: active ? 'var(--onPrimaryContainer)' : 'var(--onSurface)',
                  }}
                >
                  {diet.label}
                </button>
              );
            })}
          </div>

          {profile.dietType === 'custom' && (
            <label className="flex flex-col gap-1.5 mt-1">
              <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                Custom diet label
              </span>
              <input
                type="text"
                value={profile.customDiet}
                onChange={e => patch({ customDiet: e.target.value })}
                placeholder="Describe your custom diet (e.g. Jain, no root vegetables)"
                className={plainInputClass}
                style={inputShellStyle}
              />
            </label>
          )}
        </div>

        <div className="border-t" style={{ borderColor: 'var(--outlineVariant)' }} role="separator" />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Allergies</span>
            <CommaInput value={profile.allergies} placeholder="peanut, shellfish" onChange={allergies => patch({ allergies })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Intolerances</span>
            <CommaInput value={profile.intolerances} placeholder="lactose, gluten" onChange={intolerances => patch({ intolerances })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Ingredients to avoid</span>
            <CommaInput value={profile.avoidIngredients} placeholder="mushroom, cilantro" onChange={avoidIngredients => patch({ avoidIngredients })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Other restrictions</span>
            <CommaInput value={profile.restrictions} placeholder="no beef, no alcohol" onChange={restrictions => patch({ restrictions })} />
          </label>
        </div>

        <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>
          <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span>Restrictions are treated as hard warnings and always require your confirmation.</span>
        </p>
      </SettingsCard>

      <SettingsCard
        id="food-cooking-heading"
        title="Cooking, Taste & Portion Defaults"
        subtitle="Applied when logging quick meals"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Preferred cooking methods</span>
            <CommaInput value={profile.cookingMethods} placeholder="grilled, steamed, air-fried" onChange={cookingMethods => patch({ cookingMethods })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Milk preference</span>
            <input
              type="text"
              value={profile.milkPreference}
              onChange={e => patch({ milkPreference: e.target.value })}
              placeholder="Toned milk, oat milk, skim milk"
              className={plainInputClass}
              style={inputShellStyle}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Spice preference</span>
            <select
              value={profile.spice}
              onChange={e => patch({ spice: e.target.value as PersonalFoodProfile['spice'] })}
              className={`${plainInputClass} capitalize cursor-pointer`}
              style={inputShellStyle}
            >
              {SPICE_LEVELS.map(level => (
                <option key={level} value={level} style={{ backgroundColor: 'var(--card)', color: 'var(--onSurface)' }}>
                  {level}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Sweetness preference</span>
            <select
              value={profile.sweetness}
              onChange={e => patch({ sweetness: e.target.value as PersonalFoodProfile['sweetness'] })}
              className={`${plainInputClass} capitalize cursor-pointer`}
              style={inputShellStyle}
            >
              {SWEETNESS_LEVELS.map(level => (
                <option key={level} value={level} style={{ backgroundColor: 'var(--card)', color: 'var(--onSurface)' }}>
                  {level}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <span className="block text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
              Portion defaults
            </span>
            <p className="text-xs mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>
              Per-food serving sizes and quantities live in your personal food definitions below.
            </p>
          </div>

          <div
            className="inline-flex rounded-[6px] border p-0.5 shrink-0"
            style={subtleRowStyle}
            role="group"
            aria-label="Portion defaults"
          >
            {PORTION_SIZES.map(size => {
              const active = profile.portionSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ portionSize: size })}
                  className="settings-focus px-3 py-1.5 rounded-[5px] text-xs font-semibold capitalize transition-colors cursor-pointer min-h-[36px] sm:min-h-[30px]"
                  style={{
                    backgroundColor: active ? 'var(--card)' : 'transparent',
                    color: active ? 'var(--primary)' : 'var(--onSurfaceVariant)',
                    border: active ? '1px solid var(--outlineVariant)' : '1px solid transparent',
                  }}
                >
                  {size}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
            Other preparation preferences
          </span>
          <textarea
            rows={2}
            value={profile.otherPreferences}
            onChange={e => patch({ otherPreferences: e.target.value })}
            placeholder="e.g. less oil, no onion-garlic, extra crisp"
            className="settings-focus w-full rounded-[6px] border px-3 py-2 text-sm transition-colors"
            style={inputShellStyle}
          />
        </label>
      </SettingsCard>

      <SettingsCard
        id="food-definitions-heading"
        title="Personal Food Definitions & Learning"
        subtitle="Teach Spoons & Forks how your regular kitchen staples are prepared"
        action={
          <button
            type="button"
            onClick={() => startEdit()}
            className="settings-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold transition-colors cursor-pointer min-h-[36px]"
            style={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--primary)',
              color: 'var(--primary)',
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add food
          </button>
        }
      >
        <div
          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] border"
          style={subtleRowStyle}
        >
          <span className="text-[13px] font-medium" style={{ color: 'var(--onSurface)' }}>
            Offer to save repeated corrections as my usual preparation
          </span>
          <SettingsSwitch
            checked={profile.suggestionsEnabled}
            onToggle={() => patch({ suggestionsEnabled: !profile.suggestionsEnabled })}
            ariaLabel="Offer to save repeated corrections as my usual preparation"
          />
        </div>

        {profile.definitions.length === 0 && !draft && (
          <p
            className="text-xs rounded-[8px] p-4 border border-dashed"
            style={{ borderColor: 'var(--outlineVariant)', color: 'var(--onSurfaceVariant)' }}
          >
            No personal foods yet. Add how you usually make “Coffee”, “Salad” or “Sandwich” and short entries will use your own defaults.
          </p>
        )}

        {profile.definitions.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {profile.definitions.map(definition => {
              const isEditing = draft?.id === definition.id;
              return (
                <article
                  key={definition.id}
                  className="rounded-[8px] border p-3 flex flex-col justify-between gap-2"
                  style={{
                    backgroundColor: isEditing ? 'var(--primaryContainer)' : 'var(--surfaceContainerLow)',
                    borderColor: isEditing ? 'var(--primary)' : 'var(--outlineVariant)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate" style={{ color: 'var(--onSurface)' }}>
                        {definition.name}
                      </p>
                      {definition.aliases.length > 0 && (
                        <p className="text-xs truncate" style={{ color: 'var(--onSurfaceVariant)' }}>
                          Aliases: {definition.aliases.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(definition)}
                        aria-label={`Edit ${definition.name}`}
                        className="settings-focus inline-flex items-center justify-center w-8 h-8 rounded-[6px] border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--card)',
                          borderColor: 'var(--outlineVariant)',
                          color: 'var(--primary)',
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeDefinition(definition.id)}
                        aria-label={`Remove ${definition.name}`}
                        className="settings-focus inline-flex items-center justify-center w-8 h-8 rounded-[6px] border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--card)',
                          borderColor: 'var(--outlineVariant)',
                          color: 'var(--error)',
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {definition.preparation && (
                    <p className="text-xs" style={{ color: 'var(--onSurface)' }}>
                      {definition.preparation}
                    </p>
                  )}

                  {(definition.ingredients.length > 0 || definition.servingDescription || definition.notes) && (
                    <div
                      className="pt-2 border-t flex flex-wrap items-center justify-between gap-1 text-xs"
                      style={{ borderColor: 'var(--outlineVariant)' }}
                    >
                      <span className="tabular-nums" style={{ color: 'var(--onSurfaceVariant)' }}>
                        {definition.ingredients
                          .map(i => `${i.quantity !== undefined ? `${i.quantity} ${i.unit} ` : ''}${i.name}`)
                          .join(' · ') || definition.notes}
                      </span>
                      {definition.servingDescription && (
                        <span className="font-medium tabular-nums" style={{ color: 'var(--primary)' }}>
                          {definition.servingDescription}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {draft && (
          <div
            className="rounded-[8px] border p-4 flex flex-col gap-3"
            style={{ backgroundColor: 'var(--surfaceContainerLow)', borderColor: 'var(--primary)' }}
          >
            <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: 'var(--outlineVariant)' }}>
              <h4 className="text-sm font-semibold" style={{ color: 'var(--onSurface)' }}>
                {draft.id ? 'Edit food definition' : 'New food definition'}
              </h4>
              {draft.name.trim() && (
                <span className="text-xs font-medium" style={{ color: 'var(--primary)' }}>
                  {draft.name.trim()}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Food name</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={e => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Coffee"
                  className={plainInputClass}
                  style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                  Aliases (comma separated)
                </span>
                <CommaInput
                  value={draft.aliases}
                  onChange={aliases => setDraft({ ...draft, aliases })}
                  placeholder="filter coffee, kafi"
                  ariaLabel="Aliases"
                  surface="card"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                  Preferred preparation
                </span>
                <input
                  type="text"
                  value={draft.preparation}
                  onChange={e => setDraft({ ...draft, preparation: e.target.value })}
                  placeholder="Latte / black coffee / with milk"
                  className={plainInputClass}
                  style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                  Default serving
                </span>
                <input
                  type="text"
                  value={draft.servingDescription}
                  onChange={e => setDraft({ ...draft, servingDescription: e.target.value })}
                  placeholder="1 cup (240 ml)"
                  className={`${plainInputClass} tabular-nums`}
                  style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>Ingredients</span>
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, ingredients: [...draft.ingredients, emptyIngredient()] })}
                  className="settings-focus inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-[6px] cursor-pointer"
                  style={{ color: 'var(--primary)' }}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add ingredient
                </button>
              </div>
              {draft.ingredients.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
                  No ingredients? The preferred preparation will be looked up using the normal nutrition pipeline.
                </p>
              )}
              <div className="flex flex-col gap-2">
                {draft.ingredients.map(ingredient => (
                  <div
                    key={ingredient.id}
                    className="grid grid-cols-[1fr_5rem_5rem_2.25rem] gap-1.5 items-center"
                  >
                    <input
                      type="text"
                      value={ingredient.name}
                      onChange={e => updateIngredient(ingredient.id, { name: e.target.value })}
                      placeholder="Milk"
                      aria-label="Ingredient name"
                      className={plainInputClass}
                      style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      value={ingredient.quantity ?? ''}
                      onChange={e =>
                        updateIngredient(ingredient.id, {
                          quantity: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      placeholder="qty"
                      aria-label="Ingredient quantity"
                      className={`${plainInputClass} tabular-nums`}
                      style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                    />
                    <select
                      value={ingredient.unit}
                      onChange={e => updateIngredient(ingredient.id, { unit: e.target.value as IngredientUnit })}
                      aria-label="Ingredient unit"
                      className={`${plainInputClass} px-2 cursor-pointer`}
                      style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
                    >
                      {INGREDIENT_UNITS.map(unit => (
                        <option key={unit} value={unit} style={{ backgroundColor: 'var(--card)', color: 'var(--onSurface)' }}>
                          {unit}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          ingredients: draft.ingredients.filter(i => i.id !== ingredient.id),
                        })
                      }
                      aria-label="Remove ingredient"
                      className="settings-focus inline-flex items-center justify-center h-9 w-9 rounded-[6px] cursor-pointer"
                      style={{ color: 'var(--error)' }}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                Preparation notes (optional)
              </span>
              <input
                type="text"
                value={draft.notes}
                onChange={e => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Less sugar, extra froth"
                className={plainInputClass}
                style={{ ...inputShellStyle, backgroundColor: 'var(--card)' }}
              />
            </label>

            {draftError && (
              <p className="text-xs font-medium" role="alert" style={{ color: 'var(--error)' }}>
                {draftError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setDraftError('');
                }}
                className="settings-focus px-3 py-1.5 rounded-[6px] border text-xs font-medium cursor-pointer min-h-[38px]"
                style={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'var(--outlineVariant)',
                  color: 'var(--onSurface)',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveDraft}
                className="settings-focus inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] text-xs font-semibold cursor-pointer min-h-[38px]"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--onPrimary)' }}
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Save food
              </button>
            </div>
          </div>
        )}
      </SettingsCard>
    </div>
  );
};
