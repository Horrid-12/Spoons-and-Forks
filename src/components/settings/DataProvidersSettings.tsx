import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Eye, EyeOff, Trash2 } from 'lucide-react';
import type { AiProvider, ConfirmationMode, Settings } from '../../types';
import { AI_PROVIDERS, GEMINI_MODELS, GROQ_MODELS } from '../../lib/ai';
import {
  clearAllLocalCache,
  clearExpiredNutritionCache,
  getLocalCacheStats,
  type LocalCacheStats,
} from '../../lib/db';
import { SettingsCard, inputShellClass, inputShellStyle, plainInputClass, subtleRowStyle } from './shared';

interface DataProvidersSettingsProps {
  settings: Settings;
  onChange: (next: Settings) => void;
}

const CONFIRMATION_OPTIONS: {
  value: ConfirmationMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'smart',
    label: 'Smart (Auto-log verified & strong)',
    description:
      'Auto-logs verified database and barcode matches while asking you to confirm estimates, ambiguous items, and dietary conflicts.',
  },
  {
    value: 'always',
    label: 'Always confirm before logging',
    description:
      'Opens the review dialog for every food lookup so you can verify portion size and source before saving.',
  },
  {
    value: 'auto_estimates',
    label: 'Only confirm ambiguous & conflicts',
    description:
      'Auto-logs resolved matches including estimates, pausing only when an item is unresolved, ambiguous, or conflicts with your restrictions.',
  },
];

export const DataProvidersSettings = ({ settings, onChange }: DataProvidersSettingsProps) => {
  const [showPrimaryKey, setShowPrimaryKey] = useState(false);
  const [showFallbackKey, setShowFallbackKey] = useState(false);
  const [cacheStats, setCacheStats] = useState<LocalCacheStats | null>(null);
  const [cacheUnavailable, setCacheUnavailable] = useState(false);
  const [cacheNotice, setCacheNotice] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [cacheBusy, setCacheBusy] = useState(false);

  const refreshCacheStats = useCallback(async () => {
    try {
      const stats = await getLocalCacheStats();
      setCacheStats(stats);
      setCacheUnavailable(false);
    } catch {
      setCacheStats(null);
      setCacheUnavailable(true);
    }
  }, []);

  useEffect(() => {
    refreshCacheStats();
  }, [refreshCacheStats]);

  const primary = settings.aiProvider;
  const fallback: AiProvider = primary === 'groq' ? 'gemini' : 'groq';
  const primaryModels = primary === 'groq' ? GROQ_MODELS : GEMINI_MODELS;
  const fallbackModels = fallback === 'groq' ? GROQ_MODELS : GEMINI_MODELS;
  const selectedPrimaryModel = primary === 'groq' ? settings.groqModel : settings.geminiModel;
  const selectedFallbackModel = fallback === 'groq' ? settings.groqModel : settings.geminiModel;
  const confirmMode: ConfirmationMode = settings.confirmationMode ?? 'smart';

  const setKey = (provider: AiProvider, value: string) =>
    onChange(
      provider === 'groq'
        ? { ...settings, groqApiKey: value }
        : { ...settings, geminiApiKey: value },
    );

  const setModel = (provider: AiProvider, modelId: string) =>
    onChange(
      provider === 'groq'
        ? { ...settings, groqModel: modelId }
        : { ...settings, geminiModel: modelId },
    );

  const handleClearExpired = async () => {
    setCacheBusy(true);
    setCacheNotice('');
    try {
      const removed = await clearExpiredNutritionCache();
      await refreshCacheStats();
      setCacheNotice(removed > 0 ? `Cleared ${removed} expired cached lookup${removed === 1 ? '' : 's'}.` : 'No expired lookups to clear.');
    } catch {
      setCacheNotice('Local cache is only available inside the desktop or Android app.');
    } finally {
      setCacheBusy(false);
    }
  };

  const handleClearAll = async () => {
    setCacheBusy(true);
    setCacheNotice('');
    try {
      await clearAllLocalCache();
      await refreshCacheStats();
      setConfirmClearAll(false);
      setCacheNotice('Cleared all cached products and food lookups.');
    } catch {
      setCacheNotice('Local cache is only available inside the desktop or Android app.');
    } finally {
      setCacheBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <SettingsCard
        id="data-ai-heading"
        title="AI Provider & API Keys"
        subtitle="Meal parsing & label extraction"
      >
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Primary AI provider">
            {(Object.keys(AI_PROVIDERS) as AiProvider[]).map(provider => {
              const active = primary === provider;
              return (
                <button
                  key={provider}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange({ ...settings, aiProvider: provider })}
                  className="settings-focus rounded-[8px] p-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--primaryContainer)' : 'var(--surfaceContainerLow)',
                    border: active ? '2px solid var(--primary)' : '1px solid var(--outlineVariant)',
                    color: active ? 'var(--onPrimaryContainer)' : 'var(--onSurface)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{AI_PROVIDERS[provider]}</span>
                      <span
                        className="text-[11px] font-medium px-2 py-0.5 rounded-full border"
                        style={{
                          backgroundColor: provider === 'groq' ? 'var(--secondaryContainer)' : 'var(--card)',
                          borderColor: 'var(--outlineVariant)',
                          color: provider === 'groq' ? 'var(--onSecondaryContainer)' : 'var(--onSurfaceVariant)',
                        }}
                      >
                        {provider === 'groq' ? 'Fast · recommended' : 'Fallback'}
                      </span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--onSurfaceVariant)' }}>
                      {provider === 'groq' ? 'Low-latency primary inference' : 'Automatic failover & multimodal'}
                    </p>
                  </div>
                  {active ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden="true" />
                  ) : (
                    <Circle className="w-4 h-4 shrink-0" style={{ color: 'var(--outlineVariant)' }} aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
          <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
            Groq is used first; Gemini takes over if it is unavailable.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-8 flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
              {AI_PROVIDERS[primary]} model
            </span>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={`${AI_PROVIDERS[primary]} model`}>
              {Object.entries(primaryModels).map(([id, label]) => {
                const active = selectedPrimaryModel === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setModel(primary, id)}
                    className="settings-focus px-3 py-2 rounded-[6px] border text-xs font-semibold transition-colors cursor-pointer min-h-[38px] sm:min-h-[34px]"
                    style={{
                      backgroundColor: active ? 'var(--primary)' : 'var(--surfaceContainerLow)',
                      borderColor: active ? 'var(--primary)' : 'var(--outlineVariant)',
                      color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="lg:col-span-4 flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
              {AI_PROVIDERS[fallback]} fallback model
            </span>
            <select
              value={selectedFallbackModel}
              onChange={e => setModel(fallback, e.target.value)}
              className={`${plainInputClass} cursor-pointer`}
              style={inputShellStyle}
            >
              {Object.entries(fallbackModels).map(([id, label]) => (
                <option key={id} value={id} style={{ backgroundColor: 'var(--card)', color: 'var(--onSurface)' }}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="primary-api-key" className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                {AI_PROVIDERS[primary]} API key
              </label>
              <span
                className="text-[11px] font-medium px-2 py-0.5 rounded-[4px] border"
                style={{
                  backgroundColor: 'var(--secondaryContainer)',
                  borderColor: 'var(--outlineVariant)',
                  color: 'var(--onSecondaryContainer)',
                }}
              >
                Account-synced
              </span>
            </div>
            <div className={`${inputShellClass} gap-1.5 px-3`} style={inputShellStyle}>
              <input
                id="primary-api-key"
                type={showPrimaryKey ? 'text' : 'password'}
                value={primary === 'groq' ? settings.groqApiKey : settings.geminiApiKey}
                onChange={e => setKey(primary, e.target.value)}
                placeholder={primary === 'groq' ? 'gsk_...' : 'AIza...'}
                autoComplete="off"
                className="w-full bg-transparent border-0 p-0 font-mono text-xs"
                style={{ color: 'var(--onSurface)' }}
              />
              <button
                type="button"
                onClick={() => setShowPrimaryKey(prev => !prev)}
                aria-label={showPrimaryKey ? `Hide ${AI_PROVIDERS[primary]} API key` : `Show ${AI_PROVIDERS[primary]} API key`}
                className="settings-focus inline-flex items-center justify-center w-8 h-8 rounded-[6px] shrink-0 cursor-pointer"
                style={{ color: 'var(--onSurfaceVariant)' }}
              >
                {showPrimaryKey ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            <span className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
              Free key: {primary === 'groq' ? 'console.groq.com/keys' : 'aistudio.google.com/apikey'}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="fallback-api-key" className="text-xs font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                Fallback key · {AI_PROVIDERS[fallback]}
              </label>
              <span
                className="text-[11px] font-medium px-2 py-0.5 rounded-[4px] border"
                style={{
                  backgroundColor: 'var(--secondaryContainer)',
                  borderColor: 'var(--outlineVariant)',
                  color: 'var(--onSecondaryContainer)',
                }}
              >
                Account-synced
              </span>
            </div>
            <div className={`${inputShellClass} gap-1.5 px-3`} style={inputShellStyle}>
              <input
                id="fallback-api-key"
                type={showFallbackKey ? 'text' : 'password'}
                value={fallback === 'groq' ? settings.groqApiKey : settings.geminiApiKey}
                onChange={e => setKey(fallback, e.target.value)}
                placeholder={fallback === 'groq' ? 'gsk_...' : 'AIza...'}
                autoComplete="off"
                className="w-full bg-transparent border-0 p-0 font-mono text-xs"
                style={{ color: 'var(--onSurface)' }}
              />
              <button
                type="button"
                onClick={() => setShowFallbackKey(prev => !prev)}
                aria-label={showFallbackKey ? `Hide ${AI_PROVIDERS[fallback]} API key` : `Show ${AI_PROVIDERS[fallback]} API key`}
                className="settings-focus inline-flex items-center justify-center w-8 h-8 rounded-[6px] shrink-0 cursor-pointer"
                style={{ color: 'var(--onSurfaceVariant)' }}
              >
                {showFallbackKey ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            <span className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
              Optional, but recommended. Used only when the primary provider fails ·{' '}
              {fallback === 'groq' ? 'console.groq.com/keys' : 'aistudio.google.com/apikey'}
            </span>
          </div>
        </div>

        <div className="border-t" style={{ borderColor: 'var(--outlineVariant)' }} role="separator" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
                USDA FoodData Central
              </span>
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium"
                style={{
                  backgroundColor: 'var(--secondaryContainer)',
                  borderColor: 'var(--outlineVariant)',
                  color: 'var(--onSecondaryContainer)',
                }}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                Shared Supabase Proxy · Active
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
              Food lookups use the authenticated shared USDA proxy; personal USDA keys are not stored.
            </p>
          </div>
          <span
            className="text-xs font-medium px-2.5 py-1 rounded-[6px] border shrink-0"
            style={subtleRowStyle}
          >
            No personal key needed
          </span>
        </div>
      </SettingsCard>

      <SettingsCard
        id="data-confirmation-heading"
        title="Lookup Confirmation Mode"
        subtitle="Quick-log review behaviour"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5" role="radiogroup" aria-label="Lookup confirmation mode">
          {CONFIRMATION_OPTIONS.map(opt => {
            const active = confirmMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange({ ...settings, confirmationMode: opt.value })}
                className="settings-focus flex items-center justify-between gap-2 px-3 py-2.5 rounded-[8px] text-left transition-colors cursor-pointer min-h-[44px]"
                style={{
                  backgroundColor: active ? 'var(--primaryContainer)' : 'var(--surfaceContainerLow)',
                  border: active ? '2px solid var(--primary)' : '1px solid var(--outlineVariant)',
                  color: active ? 'var(--onPrimaryContainer)' : 'var(--onSurfaceVariant)',
                }}
              >
                <span className="text-[13px] font-semibold leading-snug">{opt.label}</span>
                {active ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden="true" />
                ) : (
                  <Circle className="w-4 h-4 shrink-0" style={{ color: 'var(--outlineVariant)' }} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
        <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
          {CONFIRMATION_OPTIONS.find(o => o.value === confirmMode)?.description}
        </p>
      </SettingsCard>

      <SettingsCard
        id="data-cache-heading"
        title="Local Nutrition Cache"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={cacheBusy || cacheUnavailable}
              onClick={handleClearExpired}
              className="settings-focus px-3 py-1.5 rounded-[6px] border text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer min-h-[36px]"
              style={{
                backgroundColor: 'var(--card)',
                borderColor: 'var(--outlineVariant)',
                color: 'var(--onSurface)',
              }}
            >
              Clear expired
            </button>
            {!confirmClearAll ? (
              <button
                type="button"
                disabled={cacheBusy || cacheUnavailable}
                onClick={() => setConfirmClearAll(true)}
                className="settings-focus inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] border text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer min-h-[36px]"
                style={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'color-mix(in srgb, var(--error) 45%, var(--outlineVariant))',
                  color: 'var(--error)',
                }}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear all cache
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={cacheBusy}
                  onClick={handleClearAll}
                  className="settings-focus px-3 py-1.5 rounded-[6px] text-xs font-semibold cursor-pointer min-h-[36px]"
                  style={{ backgroundColor: 'var(--error)', color: 'var(--onError)' }}
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  disabled={cacheBusy}
                  onClick={() => setConfirmClearAll(false)}
                  className="settings-focus px-2.5 py-1.5 rounded-[6px] border text-xs font-medium cursor-pointer min-h-[36px]"
                  style={{
                    backgroundColor: 'var(--card)',
                    borderColor: 'var(--outlineVariant)',
                    color: 'var(--onSurfaceVariant)',
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] border" style={subtleRowStyle}>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
                Barcode products (<code className="font-mono text-xs">cached_products</code>)
              </p>
              <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>Open Food Facts</p>
            </div>
            <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: 'var(--primary)' }}>
              {cacheUnavailable
                ? 'App only'
                : cacheStats === null
                  ? '—'
                  : `${cacheStats.barcodeCount} item${cacheStats.barcodeCount === 1 ? '' : 's'}`}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] border" style={subtleRowStyle}>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold" style={{ color: 'var(--onSurface)' }}>
                Nutrition lookups (<code className="font-mono text-xs">nutrition_cache</code>)
              </p>
              <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
                {cacheStats && cacheStats.expiredResolutionCount > 0
                  ? `${cacheStats.expiredResolutionCount} expired · 7–180 day TTL`
                  : '7–180 day TTL'}
              </p>
            </div>
            <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: 'var(--primary)' }}>
              {cacheUnavailable
                ? 'App only'
                : cacheStats === null
                  ? '—'
                  : `${cacheStats.resolutionCount} item${cacheStats.resolutionCount === 1 ? '' : 's'}`}
            </span>
          </div>
        </div>

        <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
          {cacheNotice || 'Only clears local SQLite cache; your food log entries stay intact.'}
        </p>
      </SettingsCard>
    </div>
  );
};
