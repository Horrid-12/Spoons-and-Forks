import { normalizeAiSettings } from './ai';
import { DEFAULT_SETTINGS } from './defaults';
import type { Settings } from '../types';

/** Strip the legacy personal USDA key from any object bound for Supabase. */
export function stripUsdaKey<T extends Record<string, unknown>>(value: T): Omit<T, 'usdaApiKey'> {
  const { usdaApiKey: _ignored, ...rest } = value;
  return rest;
}

/** Settings payload sent to Supabase: local secrets and device palette stay local. */
export function toSyncPayload(s: Settings): Record<string, unknown> {
  const { themePreset, accentColor, bgColor, cardColor, fontColor, ...syncable } = s;
  void themePreset; void accentColor; void bgColor; void cardColor; void fontColor;
  return { ...stripUsdaKey(syncable as Record<string, unknown>), ...normalizeAiSettings(s) };
}

/**
 * Merge remote settings into local state while preserving device-local values:
 * palette/theme, local AI keys (local wins), and custom day/targets.
 */
export function mergeRemoteSettings(remote: Partial<Settings> | null | undefined, cur: Settings): Settings {
  if (!remote) return cur;
  const cleanCur = stripUsdaKey(cur as unknown as Record<string, unknown>) as unknown as Settings;
  const cleanRemote = stripUsdaKey(remote as Record<string, unknown>) as Partial<Settings>;
  const merged: Settings = {
    ...cleanCur,
    ...cleanRemote,
    themePreset: cur.themePreset,
    accentColor: cur.accentColor,
    bgColor: cur.bgColor,
    cardColor: cur.cardColor,
    fontColor: cur.fontColor,
    darkAccentColor: cur.darkAccentColor,
    darkBgColor: cur.darkBgColor,
    darkCardColor: cur.darkCardColor,
    darkFontColor: cur.darkFontColor,
    themeMode: cur.themeMode,
  };
  // Local keys, provider choice and selected models win; remote settings fill in what is missing.
  Object.assign(merged, normalizeAiSettings({
    aiProvider: cur.aiProvider ?? cleanRemote.aiProvider,
    groqApiKey: cur.groqApiKey || cleanRemote.groqApiKey || '',
    groqModel: cur.groqModel ?? cleanRemote.groqModel,
    geminiApiKey: cur.geminiApiKey || cleanRemote.geminiApiKey || '',
    geminiModel: cur.geminiModel ?? cleanRemote.geminiModel,
  }));
  if (cur.dayStartHour !== DEFAULT_SETTINGS.dayStartHour) merged.dayStartHour = cur.dayStartHour;
  if (JSON.stringify(cur.targets) !== JSON.stringify(DEFAULT_SETTINGS.targets)) merged.targets = cur.targets;
  return merged;
}
