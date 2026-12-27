import { useState, useEffect, useRef } from 'react';
import { X, Eye, EyeOff, RefreshCw, User, LogOut, Download, Moon, Sun, Monitor } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { check } from '@tauri-apps/plugin-updater';
import { Settings, type AiProvider } from '../types';
import { AI_PROVIDERS, GEMINI_MODELS, GROQ_MODELS, normalizeAiSettings } from '../lib/ai';
import { isAndroid } from '../lib/platform';
import { deriveDarkPalette, getThemePreset, normalizeThemePreset, presetPalette, THEME_PRESETS, type ThemeMode, type ThemePreview } from '../lib/theme';
import { DEFAULT_SETTINGS } from '../lib/defaults';
import { supabase } from '../lib/supabaseClient';
import type { User as UserType } from '@supabase/supabase-js';
import { Ornament, CitrusIcon, CoffeeIcon, CheeseIcon } from './decor';
import { DietaryPreferences } from './DietaryPreferences';
import { DEFAULT_FOOD_PROFILE } from '../lib/preferences';

interface SettingsModalProps {
  isOpen: boolean; onClose: () => void; settings: Settings;
  onSave: (newSettings: Settings | ((prev: Settings) => Settings)) => void | Promise<void>;
  syncStatus: string; syncError: string; user: UserType | null; onSync: () => Promise<void>; onAuthChange: () => void; onOpenAuth: () => void;
  onThemeChange: (patch: ThemePreview) => void;
}

const ColorRow = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <div className="flex items-center justify-between gap-4">
    <span className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>{label}</span>
    <div className="flex items-center gap-2">
      <div className="relative w-8 h-8 rounded-lg overflow-hidden cursor-pointer" style={{ backgroundColor: value, border: '1px solid var(--outlineVariant)' }}>
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer p-0 border-none" aria-label={`Pick ${label}`} />
      </div>
      <input type="text" value={value} onChange={e => onChange(e.target.value)} className="w-24 px-2 py-1 font-mono text-xs focus:outline-none rounded-lg" style={{ background: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' }} />
    </div>
  </div>
);

export const SettingsModal = ({ isOpen, onClose, settings, onSave, syncStatus, syncError, user, onSync, onAuthChange, onOpenAuth, onThemeChange }: SettingsModalProps) => {
  const [localSettings, setLocalSettings] = useState<Settings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpen.current) setLocalSettings({ ...settings, ...normalizeAiSettings(settings) });
    wasOpen.current = isOpen;
  }, [isOpen, settings]);
  const handleModeChange = (mode: ThemeMode) => {
    const next = { ...localSettings, themeMode: mode };
    setLocalSettings(next);
    onThemeChange({
      themeMode: next.themeMode,
      themePreset: next.themePreset,
      accentColor: next.accentColor,
      bgColor: next.bgColor,
      cardColor: next.cardColor,
      fontColor: next.fontColor,
      darkAccentColor: next.darkAccentColor,
      darkBgColor: next.darkBgColor,
      darkCardColor: next.darkCardColor,
      darkFontColor: next.darkFontColor,
    });
  };
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    if (isOpen) window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving]);

  const handleSave = async () => {
    try { setSaveError(''); setSaving(true); await onSave({ ...localSettings, ...normalizeAiSettings(localSettings) }); onClose(); }
    catch (e) { setSaveError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(false); }
  };
  const handleSignOut = async () => {
    if (!window.confirm('Sign out?')) return;
    setSigningOut(true);
    try { await supabase.auth.signOut(); onAuthChange(); }
    finally { setSigningOut(false); }
  };
  const handleCheckUpdate = async () => {
    setUpdateError(''); setUpdating(true);
    try {
      const update = await check();
      if (update) await update.downloadAndInstall();
      else setUpdateError('Already up to date');
    } catch (e) { setUpdateError(e instanceof Error ? e.message : 'Update check failed'); }
    finally { setUpdating(false); }
  };
  const handleResetToDefaults = () => setLocalSettings({
    ...localSettings,
    ...presetPalette(getThemePreset('coastal')),
    ...deriveDarkPalette(DEFAULT_SETTINGS),
  });

  const paletteKeys = settings.themeMode === 'dark'
    ? [
        ['Accent', 'darkAccentColor'],
        ['Paper background', 'darkBgColor'],
        ['Card background', 'darkCardColor'],
        ['Ink / text', 'darkFontColor'],
      ] as const
    : [
        ['Accent', 'accentColor'],
        ['Paper background', 'bgColor'],
        ['Card background', 'cardColor'],
        ['Ink / text', 'fontColor'],
      ] as const;

  const fallbackProvider: AiProvider = localSettings.aiProvider === 'groq' ? 'gemini' : 'groq';
  const setKey = (provider: AiProvider, value: string) => setLocalSettings(
    provider === 'groq' ? { ...localSettings, groqApiKey: value } : { ...localSettings, geminiApiKey: value },
  );
  const setModel = (id: string) => setLocalSettings(
    localSettings.aiProvider === 'groq' ? { ...localSettings, groqModel: id } : { ...localSettings, geminiModel: id },
  );

  const sectionLabel = "block text-[10px] uppercase tracking-[.16em] font-bold mb-3";
  const inputStyle = { backgroundColor: 'var(--surfaceContainerLowest)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' };

  return (
    <AnimatedModal isOpen={isOpen} className="max-w-md max-h-[90vh] overflow-y-auto rounded-2xl" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--outlineVariant)' }}>
      <div className="flex items-center justify-between p-4 border-b" style={{ borderColor: 'var(--outlineVariant)' }}>
        <div><p className="coastal-kicker mb-0.5 flex items-center gap-1.5"><CitrusIcon className="w-3 h-3" style={{ color: 'var(--accent)' }} />Make yourself at home</p><h2 className="text-xl font-semibold">Settings</h2></div>
        <button onClick={onClose} style={{ color: 'var(--onSurfaceVariant)' }} aria-label="Close settings"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5 space-y-5">
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>Account &amp; cloud sync</label>
          <div className="rounded-2xl p-4 space-y-3" style={{ background: 'var(--raised)', border: '1px solid var(--outlineVariant)' }}>
            <div className="flex items-center justify-between gap-3"><span className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>Status</span><span className="text-xs text-right break-all" style={{ color: syncStatus.startsWith('OK') ? 'var(--accent)' : syncError ? 'var(--error)' : 'var(--onSurfaceVariant)' }}>{syncError || syncStatus || 'Not connected'}</span></div>
            {user && <div className="flex items-center justify-between gap-3"><span className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>Account</span><span className="text-xs truncate" style={{ color: 'var(--onSurface)' }}>{user.email}</span></div>}
            <div className="flex items-center gap-2">
              {user ? (
                <>
                  <button onClick={onSync} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}><RefreshCw className="w-3.5 h-3.5" />Sync now</button>
                  <button onClick={handleSignOut} disabled={signingOut} className="px-4 py-2.5 text-xs rounded-xl disabled:opacity-50" style={{ border: '1px solid var(--outlineVariant)', color: 'var(--error, #B3261E)' }}><LogOut className="w-3.5 h-3.5 inline mr-1" />Sign out</button>
                </>
              ) : (
                <button onClick={onOpenAuth} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}><User className="w-3.5 h-3.5" />Sign in</button>
              )}
            </div>
          </div>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>AI provider</label>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(AI_PROVIDERS) as AiProvider[]).map(provider => {
              const active = localSettings.aiProvider === provider;
              return (
                <button key={provider} onClick={() => setLocalSettings({ ...localSettings, aiProvider: provider })}
                  className="rounded-xl px-3 py-2.5 text-left transition-colors"
                  style={{ background: active ? 'var(--primary)' : 'var(--raised)', color: active ? 'var(--onPrimary)' : 'var(--onSurface)', border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}` }}>
                  <span className="block text-xs font-bold">{AI_PROVIDERS[provider]}</span>
                  <span className="block text-[10px] opacity-75">{provider === 'groq' ? 'Fast · recommended' : 'Fallback'}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] mt-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>Groq is used first; Gemini takes over if it is unavailable.</p>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>{AI_PROVIDERS[localSettings.aiProvider]} API key</label>
          <div className="flex items-center gap-2">
            <input type={showKey ? 'text' : 'password'} value={localSettings.aiProvider === 'groq' ? localSettings.groqApiKey : localSettings.geminiApiKey}
              onChange={e => setKey(localSettings.aiProvider, e.target.value)}
              placeholder={localSettings.aiProvider === 'groq' ? 'gsk_...' : 'AIza...'} className="flex-1 min-w-0 px-3 py-2.5 text-sm focus:outline-none rounded-xl" style={inputStyle} />
            <button type="button" onClick={() => setShowKey(!showKey)} className="p-2 rounded-xl" style={{ color: 'var(--onSurfaceVariant)', border: '1px solid var(--outlineVariant)' }} aria-label={showKey ? 'Hide API key' : 'Show API key'}>{showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
          </div>
          <p className="text-[10px] mt-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>Free key: {localSettings.aiProvider === 'groq' ? 'console.groq.com/keys' : 'aistudio.google.com/apikey'}</p>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>{AI_PROVIDERS[localSettings.aiProvider]} model</label>
          <div className="flex flex-wrap gap-2">
            {Object.entries(localSettings.aiProvider === 'groq' ? GROQ_MODELS : GEMINI_MODELS).map(([id, label]) => {
              const active = (localSettings.aiProvider === 'groq' ? localSettings.groqModel : localSettings.geminiModel) === id;
              return <button key={id} onClick={() => setModel(id)} className="flex-1 py-2 px-2 rounded-xl text-xs transition-colors" style={{ background: active ? 'var(--primary)' : 'var(--raised)', color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)', border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}` }}>{label}</button>;
            })}
          </div>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>Fallback key · {AI_PROVIDERS[fallbackProvider]}</label>
          <input type={showKey ? 'text' : 'password'} value={fallbackProvider === 'groq' ? localSettings.groqApiKey : localSettings.geminiApiKey}
            onChange={e => setKey(fallbackProvider, e.target.value)} placeholder={fallbackProvider === 'groq' ? 'gsk_...' : 'AIza...'}
            className="w-full px-3 py-2.5 text-sm focus:outline-none rounded-xl" style={inputStyle} />
          <p className="text-[10px] mt-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>Optional, but recommended. Used only when the primary provider fails.</p>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>Updates</label>
          <div className="rounded-2xl p-4 space-y-3" style={{ background: 'var(--raised)', border: '1px solid var(--outlineVariant)' }}>
            <button onClick={handleCheckUpdate} disabled={updating} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl disabled:opacity-50" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}><Download className="w-3.5 h-3.5" />{updating ? 'Checking...' : 'Check for updates'}</button>
            {updateError && <p className="text-xs" style={{ color: 'var(--error)' }}>{updateError}</p>}
          </div>
        </section>
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <label className="text-[10px] uppercase tracking-[.16em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Interface colours</label>
            {!(isAndroid() && settings.useSystemTheme) && (
              <button onClick={handleResetToDefaults} className="text-[10px] uppercase tracking-wider font-bold px-3 py-1.5 rounded-lg" style={{ color: 'var(--ink-blue)', border: '1px solid var(--outlineVariant)' }}>Reset palette</button>
            )}
          </div>
            <div className="grid grid-cols-1 gap-4 p-4 rounded-2xl" style={{ background: 'var(--raised)', border: '1px solid var(--outlineVariant)' }}>
              {!(isAndroid() && settings.useSystemTheme) && (
                <div>
                  <span className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Theme preset</span>
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    {THEME_PRESETS.map(preset => {
                      const active = normalizeThemePreset(localSettings.themePreset) === preset.id;
                      const Icon = preset.id === 'coffee' ? CoffeeIcon : preset.id === 'cheese' ? CheeseIcon : CitrusIcon;
                      return (
                        <button key={preset.id} type="button" onClick={() => setLocalSettings({ ...localSettings, ...presetPalette(preset) })} aria-pressed={active} title={preset.description}
                          className="rounded-xl p-2.5 text-left"
                          style={{
                            background: preset.light.cardColor,
                            color: preset.light.fontColor,
                            border: `1px solid ${active ? preset.light.accentColor : preset.tokens.light.outlineVariant}`,
                            boxShadow: active ? `0 0 0 1px ${preset.light.accentColor}` : undefined,
                          }}>
                          <span className="flex items-center justify-between gap-1">
                            <Icon className="w-5 h-5" style={{ color: preset.light.accentColor }} />
                            <span className="flex items-center gap-1" aria-hidden="true">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ background: preset.light.accentColor }} />
                              <span className="w-2.5 h-2.5 rounded-full" style={{ background: preset.light.bgColor, border: `1px solid ${preset.tokens.light.outlineVariant}` }} />
                            </span>
                          </span>
                          <span className="block text-[11px] font-bold mt-2 leading-tight">{preset.name}</span>
                          <span className="block text-[9px] mt-0.5 leading-snug opacity-75">{preset.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div>
                <span className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Mode</span>
                <div className="grid grid-cols-3 gap-2 mt-2">
                  {([['system', Monitor, 'System'], ['light', Sun, 'Light'], ['dark', Moon, 'Dark']] as const).map(([mode, Icon, label]) => {
                    const active = localSettings.themeMode === mode;
                    return (
                      <button key={mode} onClick={() => handleModeChange(mode)} aria-pressed={active}
                        className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold"
                        style={{ background: active ? 'var(--primary)' : 'var(--card)', color: active ? 'var(--onPrimary)' : 'var(--onSurface)', border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}` }}>
                        <Icon className="w-3.5 h-3.5" />{label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] mt-1.5" style={{ color: 'var(--onSurfaceVariant)' }}>System follows your device appearance. Light and Dark keep their own palettes.</p>
              </div>
              {!(isAndroid() && settings.useSystemTheme) && paletteKeys.map(([label, key]) => (
                <ColorRow key={key} label={label} value={localSettings[key]} onChange={v => setLocalSettings({ ...localSettings, [key]: v } as Settings)} />
              ))}
              {isAndroid() && settings.useSystemTheme && (
                <p className="text-[10px]" style={{ color: 'var(--onSurfaceVariant)' }}>Material You supplies the palette on this device; Light/Dark still applies.</p>
              )}
            </div>
          </section>
        <section className="space-y-3">
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>Dietary preferences</label>
          <div className="rounded-2xl p-4" style={{ background: 'var(--raised)', border: '1px solid var(--outlineVariant)' }}>
            <DietaryPreferences
              profile={localSettings.foodProfile ?? DEFAULT_FOOD_PROFILE}
              onChange={foodProfile => setLocalSettings({ ...localSettings, foodProfile })}
            />
          </div>
        </section>
        <section>
          <label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>Daily cycle starts at (0–23)</label>
          <input type="number" min={0} max={23} value={localSettings.dayStartHour} onChange={e => setLocalSettings({ ...localSettings, dayStartHour: Math.max(0, Math.min(23, Number(e.target.value))) })} className="w-full px-3 py-2.5 text-sm rounded-xl focus:outline-none" style={inputStyle} />
        </section>
        <section className="grid grid-cols-2 gap-4">
          {([
            ['Calories', 'calories'], ['Protein (g)', 'protein'], ['Carbs (g)', 'carbs'], ['Fats (g)', 'fat'],
          ] as const).map(([label, key]) => <div key={key}><label className={sectionLabel} style={{ color: 'var(--onSurfaceVariant)' }}>{label} target</label><input type="number" value={localSettings.targets[key]} onChange={e => setLocalSettings({ ...localSettings, targets: { ...localSettings.targets, [key]: Number(e.target.value) } })} className="w-full px-3 py-2.5 text-sm rounded-xl focus:outline-none" style={inputStyle} /></div>)}
        </section>
      </div>
      <div className="flex items-center justify-end gap-2 p-4 border-t" style={{ borderColor: 'var(--outlineVariant)' }}>
        {saveError && <span className="text-xs mr-auto" style={{ color: 'var(--error)' }}>{saveError}</span>}
        <button onClick={onClose} disabled={saving} className="px-4 py-2.5 text-xs rounded-xl disabled:opacity-50" style={{ color: 'var(--onSurfaceVariant)' }}>Cancel</button>
        <button onClick={handleSave} disabled={saving} className="px-6 py-2.5 text-xs font-bold rounded-xl disabled:opacity-50" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>{saving ? 'Saving...' : 'Save changes'}</button>
      </div>
    </AnimatedModal>
  );
};
