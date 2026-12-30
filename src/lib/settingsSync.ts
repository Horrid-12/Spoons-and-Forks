import { normalizeAiSettings } from './ai';
import { DEFAULT_SETTINGS } from './defaults';
import {
  DEFAULT_PINNED_MICRONUTRIENTS,
  normalizeMicronutrientKeyList,
  normalizeMicronutrientTargets,
} from './micronutrients';
import { DEFAULT_FOOD_PROFILE, normalizeFoodProfile } from './preferences';
import type { ConfirmationMode, Settings } from '../types';

/** Strip the legacy personal USDA key from any object bound for Supabase. */
export function stripUsdaKey<T extends Record<string, unknown>>(value: T): Omit<T, 'usdaApiKey'> {
  const { usdaApiKey: _ignored, ...rest } = value;
  return rest;
}

/** Settings payload sent to Supabase: local secrets and device palette stay local. */
export function toSyncPayload(s: Settings): Record<string, unknown> {
  const { profileOwnerId, themePreset, accentColor, bgColor, cardColor, fontColor, ...syncable } = s;
  void profileOwnerId; void themePreset; void accentColor; void bgColor; void cardColor; void fontColor;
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

  const normConfirm = (v: unknown): ConfirmationMode =>
    v === 'always' || v === 'auto_estimates' ? v : 'smart';
  const curConfirm = normConfirm(cur.confirmationMode);
  const remConfirm = normConfirm(cleanRemote.confirmationMode);
  merged.confirmationMode = curConfirm !== 'smart' ? curConfirm : remConfirm;

  const curMicroTargets = normalizeMicronutrientTargets(cur.micronutrientTargets);
  const remMicroTargets = normalizeMicronutrientTargets(cleanRemote.micronutrientTargets);
  merged.micronutrientTargets = Object.keys(curMicroTargets).length > 0 ? curMicroTargets : remMicroTargets;

  const curPinned = cur.micronutrientPinned === undefined
    ? [...DEFAULT_PINNED_MICRONUTRIENTS]
    : normalizeMicronutrientKeyList(cur.micronutrientPinned);
  const remPinned = cleanRemote.micronutrientPinned === undefined
    ? [...DEFAULT_PINNED_MICRONUTRIENTS]
    : normalizeMicronutrientKeyList(cleanRemote.micronutrientPinned);
  const pinnedCustomized = JSON.stringify(curPinned) !== JSON.stringify(DEFAULT_PINNED_MICRONUTRIENTS);
  merged.micronutrientPinned = pinnedCustomized ? curPinned : remPinned;

  const curDisabled = normalizeMicronutrientKeyList(cur.micronutrientDisabled);
  const remDisabled = normalizeMicronutrientKeyList(cleanRemote.micronutrientDisabled);
  merged.micronutrientDisabled = curDisabled.length > 0 ? curDisabled : remDisabled;

  // Dietary profiles are account-scoped. On an account switch, never carry the
  // previous account's profile over; for the same account keep the newer edit.
  const remoteOwner = (remote as Partial<Settings>).profileOwnerId;
  const curProfile = normalizeFoodProfile(cur.foodProfile);
  const remoteProfile = remote.foodProfile ? normalizeFoodProfile(remote.foodProfile) : undefined;
  const sameOwner = !!remoteOwner && remoteOwner === cur.profileOwnerId;
  if (remoteProfile && (!sameOwner || remoteProfile.updatedAt >= curProfile.updatedAt)) {
    merged.foodProfile = remoteProfile;
  } else if (remoteOwner && !sameOwner && cur.profileOwnerId) {
    merged.foodProfile = DEFAULT_FOOD_PROFILE;
  } else {
    merged.foodProfile = curProfile;
  }
  merged.profileOwnerId = remoteOwner || cur.profileOwnerId || '';
  return merged;
}
