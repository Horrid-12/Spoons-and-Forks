import { useState } from 'react';
import { check } from '@tauri-apps/plugin-updater';
import type { User as UserType } from '@supabase/supabase-js';
import { AlertCircle, CheckCircle2, Download, LogOut, RefreshCw, User } from 'lucide-react';
import pkg from '../../../package.json';
import { isAndroid } from '../../lib/platform';
import { supabase } from '../../lib/supabaseClient';
import { SettingsCard, subtleRowStyle } from './shared';

interface AccountSettingsProps {
  user: UserType | null;
  syncStatus: string;
  syncError: string;
  onSync: () => Promise<void>;
  onAuthChange: () => void;
  onOpenAuth: () => void;
}

export const AccountSettings = ({
  user,
  syncStatus,
  syncError,
  onSync,
  onAuthChange,
  onOpenAuth,
}: AccountSettingsProps) => {
  const [syncing, setSyncing] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');
  const [updateIsError, setUpdateIsError] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSync();
    } finally {
      setSyncing(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
      setConfirmSignOut(false);
      onAuthChange();
    } finally {
      setSigningOut(false);
    }
  };

  const handleCheckUpdate = async () => {
    if (isAndroid()) {
      window.open('https://github.com/Horrid-12/Spoons-and-Forks/releases', '_blank');
      return;
    }
    setUpdateMessage('');
    setUpdateIsError(false);
    setUpdating(true);
    try {
      const update = await check();
      if (update) {
        setUpdateMessage(`Downloading update v${update.version}...`);
        await update.downloadAndInstall();
      } else {
        setUpdateMessage('Already up to date.');
      }
    } catch (e) {
      setUpdateIsError(true);
      setUpdateMessage(e instanceof Error ? e.message : 'Update check failed');
    } finally {
      setUpdating(false);
    }
  };

  const isHealthySync = syncStatus.startsWith('OK') || syncStatus.includes('pulled') || syncStatus.includes('refreshed') || syncStatus.includes('signed in');
  const statusText = syncError || syncStatus || (user ? 'Connected' : 'Not connected');

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <SettingsCard
        id="account-sync-heading"
        title="Account & Cloud Sync"
        subtitle="Supabase profile & journal backup"
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-[8px] border" style={subtleRowStyle}>
            <span className="text-[13px] font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
              Sync status
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium break-all"
              style={{
                backgroundColor: syncError
                  ? 'var(--errorContainer)'
                  : isHealthySync
                    ? 'var(--secondaryContainer)'
                    : 'var(--card)',
                borderColor: 'var(--outlineVariant)',
                color: syncError
                  ? 'var(--onErrorContainer)'
                  : isHealthySync
                    ? 'var(--onSecondaryContainer)'
                    : 'var(--onSurfaceVariant)',
              }}
            >
              {syncError ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--error)' }} aria-hidden="true" />
              ) : (
                <CheckCircle2
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: isHealthySync ? 'var(--accent)' : 'var(--onSurfaceVariant)' }}
                  aria-hidden="true"
                />
              )}
              {statusText}
            </span>
          </div>

          {user && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-[8px] border" style={subtleRowStyle}>
              <span className="text-[13px] font-medium" style={{ color: 'var(--onSurfaceVariant)' }}>
                Account email
              </span>
              <span className="text-sm font-semibold truncate" style={{ color: 'var(--onSurface)' }}>
                {user.email}
              </span>
            </div>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t"
          style={{ borderColor: 'var(--outlineVariant)' }}
        >
          <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
            Personal food profile is scoped per account (<code className="font-mono">food_profiles</code>).
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={syncing}
                  className="settings-focus inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[6px] text-xs font-semibold disabled:opacity-50 cursor-pointer min-h-[40px] sm:min-h-[36px]"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--onPrimary)' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {syncing ? 'Syncing...' : 'Sync now'}
                </button>
                {!confirmSignOut ? (
                  <button
                    type="button"
                    onClick={() => setConfirmSignOut(true)}
                    disabled={signingOut}
                    className="settings-focus inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[6px] border text-xs font-semibold disabled:opacity-50 cursor-pointer min-h-[40px] sm:min-h-[36px]"
                    style={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'color-mix(in srgb, var(--error) 45%, var(--outlineVariant))',
                      color: 'var(--error)',
                    }}
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={signingOut}
                      className="settings-focus px-3 py-2 rounded-[6px] text-xs font-semibold disabled:opacity-50 cursor-pointer min-h-[40px] sm:min-h-[36px]"
                      style={{ backgroundColor: 'var(--error)', color: 'var(--onError)' }}
                    >
                      {signingOut ? 'Signing out...' : 'Confirm sign out'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmSignOut(false)}
                      disabled={signingOut}
                      className="settings-focus px-3 py-2 rounded-[6px] border text-xs font-medium cursor-pointer min-h-[40px] sm:min-h-[36px]"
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
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="settings-focus inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] text-xs font-semibold cursor-pointer min-h-[40px] sm:min-h-[36px]"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--onPrimary)' }}
              >
                <User className="w-3.5 h-3.5" aria-hidden="true" />
                Sign in
              </button>
            )}
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        id="account-updates-heading"
        title="App & Updates"
        subtitle="Release channel & build"
      >
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 rounded-[8px] border"
          style={subtleRowStyle}
        >
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--onSurface)' }}>
                Spoons &amp; Forks · v{pkg.version}
              </span>
              <span
                className="text-xs font-medium px-2 py-0.5 rounded-[4px] border"
                style={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'var(--outlineVariant)',
                  color: 'var(--onSurfaceVariant)',
                }}
              >
                {isAndroid() ? 'Android' : 'Desktop · Tauri'}
              </span>
            </div>
            <p
              className="text-xs"
              role={updateIsError ? 'alert' : undefined}
              style={{
                color: updateIsError
                  ? 'var(--error)'
                  : updateMessage
                    ? 'var(--accent)'
                    : 'var(--onSurfaceVariant)',
              }}
            >
              {updateMessage || 'Check for newer desktop or Android releases.'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCheckUpdate}
            disabled={updating}
            className="settings-focus inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[6px] border text-xs font-semibold disabled:opacity-50 cursor-pointer min-h-[40px] sm:min-h-[36px]"
            style={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--outlineVariant)',
              color: 'var(--primary)',
            }}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {updating ? 'Checking...' : isAndroid() ? 'View releases' : 'Check for updates'}
          </button>
        </div>
      </SettingsCard>
    </div>
  );
};
