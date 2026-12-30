import { useEffect, useMemo, useState } from 'react';
import type { User as UserType } from '@supabase/supabase-js';
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, Database, Palette, UserCog, UtensilsCrossed } from 'lucide-react';
import type { Settings } from '../../types';
import { normalizeAiSettings } from '../../lib/ai';
import { CheckerStrip } from '../decor';
import { NutritionSettings } from './NutritionSettings';
import { FoodProfileSettings } from './FoodProfileSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { DataProvidersSettings } from './DataProvidersSettings';
import { AccountSettings } from './AccountSettings';

export type SettingsTab = 'nutrition' | 'food' | 'appearance' | 'data' | 'account';

interface SettingsViewProps {
  settings: Settings;
  onSave: (newSettings: Settings | ((prev: Settings) => Settings)) => void | Promise<void>;
  onBack: () => void;
  onPreviewTheme: (preview: Settings | null) => void;
  syncStatus: string;
  syncError: string;
  user: UserType | null;
  onSync: () => Promise<void>;
  onAuthChange: () => void;
  onOpenAuth: () => void;
}

const TABS: {
  id: SettingsTab;
  label: string;
  Icon: typeof UtensilsCrossed;
}[] = [
  { id: 'nutrition', label: 'Nutrition & Goals', Icon: UtensilsCrossed },
  { id: 'food', label: 'Food Profile', Icon: BookOpen },
  { id: 'appearance', label: 'Appearance', Icon: Palette },
  { id: 'data', label: 'Data & Providers', Icon: Database },
  { id: 'account', label: 'Account & App', Icon: UserCog },
];

const isTextEditingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};

export const SettingsView = ({
  settings,
  onSave,
  onBack,
  onPreviewTheme,
  syncStatus,
  syncError,
  user,
  onSync,
  onAuthChange,
  onOpenAuth,
}: SettingsViewProps) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('nutrition');
  const [localSettings, setLocalSettings] = useState<Settings>(() => ({
    ...settings,
    ...normalizeAiSettings(settings),
  }));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  // Sync external updates (e.g. post-sync pull) when there are no unsaved edits.
  const isDirty = useMemo(
    () => JSON.stringify(localSettings) !== JSON.stringify({ ...settings, ...normalizeAiSettings(settings) }),
    [localSettings, settings],
  );

  useEffect(() => {
    if (!isDirty) {
      setLocalSettings({ ...settings, ...normalizeAiSettings(settings) });
    }
  }, [settings, isDirty]);

  useEffect(() => {
    return () => onPreviewTheme(null);
  }, [onPreviewTheme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !isTextEditingTarget(e.target)) {
        onPreviewTheme(null);
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack, onPreviewTheme, saving]);

  const handleLocalChange = (next: Settings) => {
    setJustSaved(false);
    setSaveError('');
    setLocalSettings(next);
    onPreviewTheme(next);
  };

  const handleDiscard = () => {
    setSaveError('');
    setJustSaved(false);
    setLocalSettings({ ...settings, ...normalizeAiSettings(settings) });
    onPreviewTheme(null);
  };

  const handleBack = () => {
    onPreviewTheme(null);
    onBack();
  };

  const handleSave = async () => {
    try {
      setSaveError('');
      setSaving(true);
      const normalized = { ...localSettings, ...normalizeAiSettings(localSettings) };
      await onSave(normalized);
      onPreviewTheme(null);
      setJustSaved(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = TABS.find(t => t.id === activeTab) ?? TABS[0];
  const syncHealthy =
    syncStatus.startsWith('OK') ||
    syncStatus.includes('pulled') ||
    syncStatus.includes('refreshed') ||
    syncStatus.includes('signed in');

  const statusBadge = () => {
    if (syncError) {
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium"
          style={{
            backgroundColor: 'var(--errorContainer)',
            borderColor: 'var(--outlineVariant)',
            color: 'var(--onErrorContainer)',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--error)' }} aria-hidden="true" />
          Sync issue
        </span>
      );
    }
    if (isDirty) {
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium"
          style={{
            backgroundColor: 'var(--primaryContainer)',
            borderColor: 'var(--outlineVariant)',
            color: 'var(--onPrimaryContainer)',
          }}
        >
          Unsaved changes
        </span>
      );
    }
    if (justSaved || syncHealthy) {
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium"
          style={{
            backgroundColor: 'var(--secondaryContainer)',
            borderColor: 'var(--outlineVariant)',
            color: 'var(--onSecondaryContainer)',
          }}
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          {justSaved ? 'Saved' : 'Synced'}
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium"
        style={{
          backgroundColor: 'var(--card)',
          borderColor: 'var(--outlineVariant)',
          color: 'var(--onSurfaceVariant)',
        }}
      >
        {user ? 'Ready' : 'Local only'}
      </span>
    );
  };

  const renderSection = () => {
    switch (activeTab) {
      case 'nutrition':
        return <NutritionSettings settings={localSettings} onChange={handleLocalChange} />;
      case 'food':
        return (
          <FoodProfileSettings
            profile={localSettings.foodProfile}
            onChange={foodProfile => handleLocalChange({ ...localSettings, foodProfile })}
          />
        );
      case 'appearance':
        return <AppearanceSettings settings={localSettings} onChange={handleLocalChange} />;
      case 'data':
        return <DataProvidersSettings settings={localSettings} onChange={handleLocalChange} />;
      case 'account':
        return (
          <AccountSettings
            user={user}
            syncStatus={syncStatus}
            syncError={syncError}
            onSync={onSync}
            onAuthChange={onAuthChange}
            onOpenAuth={() => {
              onPreviewTheme(null);
              onOpenAuth();
            }}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Desktop Left Navigation Rail (fixed 220px) */}
      <aside
        className="hidden md:flex w-[220px] shrink-0 min-h-screen border-r flex-col justify-between px-4 py-6"
        style={{
          backgroundColor: 'var(--surfaceContainerLow)',
          borderColor: 'var(--outlineVariant)',
        }}
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2 px-1">
            <button
              type="button"
              onClick={handleBack}
              className="settings-focus inline-flex items-center gap-1.5 text-xs font-medium w-fit rounded-[6px] px-1.5 py-1 -ml-1.5 cursor-pointer"
              style={{ color: 'var(--onSurfaceVariant)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Journal
            </button>
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--onSurface)' }}>
              Settings
            </h1>
          </div>

          <nav aria-label="Settings sections" className="flex flex-col gap-1">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className="settings-focus relative flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13px] font-medium text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--card)' : 'transparent',
                    color: active ? 'var(--primary)' : 'var(--onSurfaceVariant)',
                    border: active ? '1px solid var(--outlineVariant)' : '1px solid transparent',
                  }}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 w-[3px] h-[18px] rounded-r-full"
                      style={{ backgroundColor: 'var(--primary)' }}
                    />
                  )}
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <footer
          className="pt-4 border-t px-1 flex items-center gap-2 text-xs"
          style={{ borderColor: 'var(--outlineVariant)', color: 'var(--onSurfaceVariant)' }}
        >
          {syncError ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--error)' }} aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: syncHealthy ? 'var(--accent)' : 'var(--onSurfaceVariant)' }}
              aria-hidden="true"
            />
          )}
          <span className="truncate">
            {syncError ? 'Sync error' : syncHealthy ? 'Synced' : user ? 'Signed in' : 'Device only'}
          </span>
        </footer>
      </aside>

      {/* Mobile / Android Sticky Top Bar + Scrollable Pill Tabs */}
      <header
        className="md:hidden sticky top-0 z-30 border-b"
        style={{
          backgroundColor: 'var(--surfaceContainerLow)',
          borderColor: 'var(--outlineVariant)',
        }}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
          <button
            type="button"
            onClick={handleBack}
            className="settings-focus inline-flex items-center gap-1 text-sm font-medium px-2 py-1 -ml-2 rounded-[6px] min-h-[44px] cursor-pointer"
            style={{ color: 'var(--onSurfaceVariant)' }}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Journal
          </button>
          <h1 className="text-lg font-bold tracking-tight" style={{ color: 'var(--onSurface)' }}>
            Settings
          </h1>
          <div className="shrink-0">{statusBadge()}</div>
        </div>

        <CheckerStrip className="h-[4px] opacity-75" style={{ backgroundSize: '10px 10px' }} />

        <nav
          aria-label="Settings categories"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4 py-2"
          style={{ backgroundColor: 'var(--bg)' }}
        >
          {TABS.map(({ id, label }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={active ? 'page' : undefined}
                className="settings-focus shrink-0 inline-flex items-center px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap min-h-[40px] cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--primary)' : 'var(--card)',
                  borderColor: active ? 'var(--primary)' : 'var(--outlineVariant)',
                  color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)',
                }}
              >
                {label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content Pane */}
      <main className="flex-1 min-w-0 px-4 py-4 md:px-7 md:py-6">
        <div className="max-w-[880px] mx-auto flex flex-col gap-5">
          {/* Desktop Section Header + Checkerboard Trim */}
          <header className="hidden md:flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <h2 className="text-2xl font-bold tracking-tight truncate" style={{ color: 'var(--onSurface)' }}>
                  {activeMeta.label}
                </h2>
                {statusBadge()}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isDirty && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDiscard}
                    className="settings-focus px-3.5 py-2 rounded-[6px] border text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--outlineVariant)',
                      color: 'var(--onSurface)',
                    }}
                  >
                    Discard
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="settings-focus px-4 py-2 rounded-[6px] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--onPrimary)',
                  }}
                >
                  {saving ? 'Saving...' : justSaved && !isDirty ? 'Saved' : 'Save changes'}
                </button>
              </div>
            </div>

            <CheckerStrip className="h-[5px] rounded-[4px] opacity-75" style={{ backgroundSize: '10px 10px' }} />
          </header>

          {saveError && (
            <p
              role="alert"
              className="text-xs font-medium px-3 py-2 rounded-[6px] border"
              style={{
                backgroundColor: 'var(--errorContainer)',
                borderColor: 'var(--error)',
                color: 'var(--onErrorContainer)',
              }}
            >
              {saveError}
            </p>
          )}

          {renderSection()}
        </div>
      </main>

      {/* Mobile / Android Sticky Bottom Save Bar */}
      <footer
        className="md:hidden sticky bottom-0 z-30 border-t px-4 py-3"
        style={{
          backgroundColor: 'var(--surfaceContainerLow)',
          borderColor: 'var(--outlineVariant)',
        }}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={isDirty ? handleDiscard : handleBack}
            className="settings-focus inline-flex items-center justify-center rounded-[6px] border text-sm font-semibold min-h-[44px] disabled:opacity-50 cursor-pointer"
            style={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--outlineVariant)',
              color: 'var(--onSurface)',
            }}
          >
            {isDirty ? 'Discard' : 'Back'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="settings-focus inline-flex items-center justify-center rounded-[6px] text-sm font-semibold min-h-[44px] disabled:opacity-50 cursor-pointer"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--onPrimary)',
            }}
          >
            {saving ? 'Saving...' : justSaved && !isDirty ? 'Saved' : 'Save changes'}
          </button>
        </div>
      </footer>
    </div>
  );
};
