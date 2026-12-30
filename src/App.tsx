import { useState, useEffect, useCallback, useRef, CSSProperties } from 'react';
import { Header } from './components/Header';
import { LogInput } from './components/LogInput';
import { MacroDashboard } from './components/MacroDashboard';
import { MicronutrientPanel } from './components/MicronutrientPanel';
import { TodaysLog } from './components/TodaysLog';
import { SettingsView } from './components/settings/SettingsView';
import { HistoryModal } from './components/HistoryModal';
import { AuthModal } from './components/AuthModal';
import { useSettings } from './hooks/useSettings';
import { useFoodLog } from './hooks/useFoodLog';
import {
  importFromLocalStorage, pullFromSupabase, pushLocalToSupabase,
  testSupabaseConnection, pullSettingsFromSupabase, loadSettings,
  getMigrationFlag, setMigrationFlag, deleteEntryById, insertEntry,
} from './lib/db';
import { normalizeAiSettings, parseFoodWithAI } from './lib/ai';
import { mergeRemoteSettings } from './lib/settingsSync';
import { planLegacySplits } from './lib/legacySplit';
import { inferMealType } from './lib/mealType';
import { supabase } from './lib/supabaseClient';
import { isAndroid } from './lib/platform';
import { listenForOAuthRedirect } from './lib/oauth';
import type { User } from '@supabase/supabase-js';
import { PullToRefresh } from './components/PullToRefresh';
import { SectionTitle, Ornament } from './components/decor';
import { StatsSummary } from './components/StatsSummary';
import { StatisticsView } from './components/StatisticsView';
import { AndroidPreview } from './components/AndroidPreview';
import { DEFAULT_SETTINGS } from './lib/defaults';
import { getThemeVars, resolveThemeMode } from './lib/theme';

function App() {
  const { settings, setSettings, replaceSettings, loading: settingsLoading } = useSettings();
  const { entries, todaysEntries, addEntry, deleteEntry, updateEntry, reload, loading: logLoading } =
    useFoodLog(settings?.dayStartHour ?? DEFAULT_SETTINGS.dayStartHour);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [view, setView] = useState<'dashboard' | 'statistics' | 'settings'>('dashboard');
  const [previewSettings, setPreviewSettings] = useState<typeof settings | null>(null);
  const [imported, setImported] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [m3Ready, setM3Ready] = useState(false);
  const [syncReady, setSyncReady] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateVersion, setUpdateVersion] = useState('');
  const [synced, setSynced] = useState(0);
  const [syncError, setSyncError] = useState('');
  const [authError, setAuthError] = useState('');
  const [syncStatus, setSyncStatus] = useState('');
  const syncLockRef = useRef(Promise.resolve());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const legacySplitRunning = useRef(false);
  const micronutrientBackfillRunning = useRef(false);
  const staleSnackRepairRunning = useRef(false);

  const mergeSettings = useCallback((remote: typeof settings) => {
    const cur = settingsRef.current;
    if (!remote || !cur) return;
    setSettings(mergeRemoteSettings(remote, cur));
  }, [setSettings]);

  /** Load the local settings belonging to the signed-in owner before merging remote data. */
  const alignProfileOwner = useCallback(async (userId: string | null) => {
    const nextOwner = userId || 'local';
    if (settingsRef.current?.profileOwnerId === nextOwner) return;
    try {
      const local = await loadSettings(nextOwner);
      settingsRef.current = local;
      replaceSettings(local);
    } catch {
      const cur = settingsRef.current;
      if (!cur) return;
      const next = { ...cur, foodProfile: DEFAULT_SETTINGS.foodProfile, profileOwnerId: nextOwner };
      settingsRef.current = next;
      replaceSettings(next);
    }
  }, [replaceSettings]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemPrefersDark(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  // One-time backfill: old comma-separated entries become separate items in
  // the same meal. Totals are preserved by planLegacySplits.
  useEffect(() => {
    if (!syncReady || settingsLoading || logLoading || !settings || legacySplitRunning.current) return;
    const ai = normalizeAiSettings(settings);
    if (!ai.groqApiKey.trim() && !ai.geminiApiKey.trim()) return;
    legacySplitRunning.current = true;
    (async () => {
      try {
        if (await getMigrationFlag('legacyMealSplitDone')) return;
        const plans = await planLegacySplits(entries, ai);
        for (const plan of plans) {
          await deleteEntryById(plan.removeId);
          for (const entry of plan.add) await insertEntry(entry);
        }
        await setMigrationFlag('legacyMealSplitDone');
        if (plans.length > 0) reload();
      } catch (error) {
        console.warn('[meal-split] legacy backfill skipped:', error);
      } finally {
        legacySplitRunning.current = false;
      }
    })();
  }, [syncReady, settings, settingsLoading, logLoading, entries, reload]);

  // One-time repair for today's entries that inherited the old stale "snack"
  // default or were overwritten by a remote row that could not sync meal_type.
  useEffect(() => {
    if (!syncReady || settingsLoading || logLoading || !settings || staleSnackRepairRunning.current) return;
    staleSnackRepairRunning.current = true;
    (async () => {
      try {
        if (await getMigrationFlag('staleSnackMealRepairV3Done')) return;
        for (const entry of todaysEntries) {
          if (entry.mealType !== 'snack') continue;
          const inferred = inferMealType(entry.timestamp);
          if (inferred !== 'snack') await updateEntry(entry.id, { mealType: inferred });
        }
        await setMigrationFlag('staleSnackMealRepairV3Done');
      } catch (error) {
        console.warn('[meal-type] repair skipped:', error);
      } finally {
        staleSnackRepairRunning.current = false;
      }
    })();
  }, [syncReady, settingsLoading, logLoading, settings, todaysEntries, updateEntry]);

  // One-time estimate for today's older entries that predate micronutrient tracking.
  useEffect(() => {
    if (!syncReady || settingsLoading || logLoading || !settings || micronutrientBackfillRunning.current) return;
    const ai = normalizeAiSettings(settings);
    if (!ai.groqApiKey.trim() && !ai.geminiApiKey.trim()) return;
    const candidates = todaysEntries.filter(e => !e.micronutrients && e.description.trim()).slice(0, 12);
    if (candidates.length === 0) return;
    micronutrientBackfillRunning.current = true;
    (async () => {
      try {
        if (await getMigrationFlag('micronutrientAiBackfillDone')) return;
        for (const entry of candidates) {
          try {
            const [estimate] = await parseFoodWithAI(entry.description, ai);
            if (estimate?.micronutrients) {
              await updateEntry(entry.id, { micronutrients: estimate.micronutrients });
            }
          } catch (error) {
            console.warn('[micronutrients] backfill skipped entry:', error);
          }
        }
        await setMigrationFlag('micronutrientAiBackfillDone');
      } catch (error) {
        console.warn('[micronutrients] backfill skipped:', error);
      } finally {
        micronutrientBackfillRunning.current = false;
      }
    })();
  }, [syncReady, settings, settingsLoading, logLoading, todaysEntries, updateEntry]);

  const activeThemeSettings = previewSettings ?? settings;

  useEffect(() => {
    if (!activeThemeSettings) return;
    if (isAndroid() && activeThemeSettings.useSystemTheme) {
      let cancelled = false;
      const mode = resolveThemeMode(activeThemeSettings.themeMode);
      import('tauri-plugin-m3').then(({ M3 }) => {
        if (cancelled) return;
        return M3.applyColors(mode).then(() => {
          if (cancelled) return;
          return M3.setBarColor(mode).then(() => {
            if (!cancelled) setM3Ready(true);
          });
        });
      }).catch(() => {
        if (!cancelled) setM3Ready(true);
      });
      return () => { cancelled = true; };
    } else {
      setM3Ready(true);
    }
  }, [activeThemeSettings, systemPrefersDark]);

  useEffect(() => {
    import('@tauri-apps/plugin-updater').then(({ check }) => {
      check().then(u => {
        if (u) {
          setUpdateAvailable(true);
          setUpdateVersion(u.version);
        }
      }).catch(() => {});
    }).catch(() => {});
  }, []);

  useEffect(() => {
    return listenForOAuthRedirect(message => {
      setAuthError(message);
      setIsAuthOpen(true);
    });
  }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      setAuthChecked(true);
      if (event === 'SIGNED_IN' && session?.user) {
        setUser(session.user);
        await alignProfileOwner(session.user.id);
        await syncLockRef.current;
        const syncOp = (async () => {
          const status = await testSupabaseConnection();
          setSyncStatus(status);
          if (status.startsWith('OK')) {
            const { pulled } = await pullFromSupabase();
            const { pushed } = await pushLocalToSupabase();
            const remoteSettings = await pullSettingsFromSupabase();
            if (remoteSettings) mergeSettings(remoteSettings);
            reload();
            if (pulled > 0) setSynced(pulled);
            setSyncStatus(`signed in: pulled ${pulled}, pushed ${pushed}`);
          }
        })();
        syncLockRef.current = syncOp.then(() => {}, () => {});
        await syncOp;
        setSyncReady(true);
      } else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') {
        setUser(session?.user ?? null);
        await alignProfileOwner(session?.user?.id ?? null);
        if (!session?.user) setSyncStatus('');
      }
    });

    supabase.auth.getUser().then(async ({ data }) => {
      if (data.user) {
        setUser(data.user);
        await alignProfileOwner(data.user.id);
        const syncOp = (async () => {
          const status = await testSupabaseConnection();
          setSyncStatus(status);
          if (status.startsWith('OK')) {
            const { pulled } = await pullFromSupabase();
            const { pushed } = await pushLocalToSupabase();
            const remoteSettings = await pullSettingsFromSupabase();
            if (remoteSettings) mergeSettings(remoteSettings);
            reload();
            if (pulled > 0) setSynced(pulled);
            setSyncStatus(`pulled ${pulled}, pushed ${pushed}`);
          }
        })();
        syncLockRef.current = syncOp.then(() => {}, () => {});
        await syncOp;
      }
    }).finally(() => { setAuthChecked(true); setSyncReady(true); });
    importFromLocalStorage().then(did => { if (did) setImported(true); });

    return () => subscription.unsubscribe();
  }, []);

  const handleAuthChange = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    setAuthChecked(true);
    setUser(data.user ?? null);
    await alignProfileOwner(data.user?.id ?? null);
    setSynced(0);
    setSyncError('');

    if (data.user) {
      const status = await testSupabaseConnection();
      setSyncStatus(status);
      if (status.startsWith('OK')) {
        try {
          const { pulled } = await pullFromSupabase();
          if (pulled > 0) {
            setSynced(pulled);
          }
          const { pushed, errors } = await pushLocalToSupabase();
          if (pushed > 0) {
            setSyncStatus(`pulled ${pulled}, pushed ${pushed} entries`);
          }
          if (errors.length > 0) {
            setSyncError(`push errors: ${errors.join('; ')}`);
          }
          const remoteSettings = await pullSettingsFromSupabase();
          if (remoteSettings) mergeSettings(remoteSettings);
          reload();
        } catch (e) {
          setSyncError(e instanceof Error ? e.message : 'Sync failed');
        }
      } else {
        setSyncError(status);
      }
    } else {
      setSyncStatus('');
    }
  }, [reload]);

  const handleUpdate = useCallback(async () => {
    if (isAndroid()) {
      window.open('https://github.com/Horrid-12/Spoons-and-Forks/releases', '_blank');
    } else {
      import('@tauri-apps/plugin-updater').then(({ check }) => {
        check().then(u => {
          if (u) u.downloadAndInstall();
        }).catch(() => {});
      }).catch(() => {});
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    const status = await testSupabaseConnection();
    setSyncStatus(status);
    if (status.startsWith('OK')) {
      const { pulled } = await pullFromSupabase();
      const { pushed } = await pushLocalToSupabase();
      const remoteSettings = await pullSettingsFromSupabase();
      if (remoteSettings) mergeSettings(remoteSettings);
      reload();
      if (pulled > 0) setSynced(pulled);
      setSyncStatus(`refreshed: pulled ${pulled}, pushed ${pushed}`);
    }
    if (isAndroid() && settingsRef.current?.useSystemTheme) {
      const mode = resolveThemeMode(settingsRef.current.themeMode);
      import('tauri-plugin-m3').then(({ M3 }) => {
        M3.applyColors(mode).catch(() => {});
        M3.setBarColor(mode).catch(() => {});
      }).catch(() => {});
    }
  }, [reload]);

  useEffect(() => {
    if (!activeThemeSettings || (isAndroid() && activeThemeSettings.useSystemTheme)) return;
    const vars = getThemeVars(activeThemeSettings);
    const root = document.documentElement;
    const mode = resolveThemeMode(activeThemeSettings.themeMode);
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    document.body.style.backgroundColor = vars['--bg'];
    document.body.style.color = vars['--onBackground'];
    return () => {
      root.removeAttribute('data-theme');
      root.style.colorScheme = '';
      document.body.style.backgroundColor = '';
      document.body.style.color = '';
    };
  }, [activeThemeSettings?.themeMode, activeThemeSettings?.themePreset, activeThemeSettings?.bgColor, activeThemeSettings?.cardColor, activeThemeSettings?.fontColor, activeThemeSettings?.darkBgColor, activeThemeSettings?.darkCardColor, activeThemeSettings?.darkFontColor, activeThemeSettings?.darkAccentColor, activeThemeSettings?.accentColor, activeThemeSettings?.useSystemTheme, systemPrefersDark]);

  const updateFoodProfile = useCallback((foodProfile: typeof DEFAULT_SETTINGS.foodProfile) => {
    setSettings(prev => prev ? { ...prev, foodProfile } : prev);
  }, [setSettings]);

  if (!authChecked || settingsLoading || logLoading || !settings || (isAndroid() && settings.useSystemTheme && !m3Ready)) {
    return (
      <div className="min-h-screen flex items-center justify-center font-mono text-[10px] uppercase tracking-widest" style={{ backgroundColor: 'var(--bg, #FFFFFF)', color: 'var(--onBackground, #25345B)' }}>
        Getting the table ready...
      </div>
    );
  }

  const useM3 = isAndroid() && activeThemeSettings!.useSystemTheme;
  const containerStyle = (useM3 ? {} : getThemeVars(activeThemeSettings!)) as CSSProperties;

  if (!user) {
    return (
      <div style={{ ...containerStyle, backgroundColor: useM3 ? 'var(--background)' : 'var(--bg, var(--background))', color: useM3 ? 'var(--onBackground)' : 'var(--font, var(--onBackground))', fontFamily: "'Epilogue', sans-serif" }} className="coastal-app min-h-screen">
        <AuthModal isOpen hideClose onClose={() => {}} onAuthChange={handleAuthChange} externalError={authError} />
      </div>
    );
  }

  return (
    <div style={{ ...containerStyle, backgroundColor: useM3 ? 'var(--background)' : 'var(--bg, var(--background))', color: useM3 ? 'var(--onBackground)' : 'var(--font, var(--onBackground))', fontFamily: "'Epilogue', sans-serif" }} className="coastal-app min-h-screen">
      {view === 'settings' ? (
        <SettingsView
          settings={settings}
          onSave={setSettings}
          onBack={() => { setPreviewSettings(null); setView('dashboard'); }}
          onPreviewTheme={setPreviewSettings}
          syncStatus={syncStatus}
          syncError={syncError}
          user={user}
          onSync={handleRefresh}
          onAuthChange={handleAuthChange}
          onOpenAuth={() => { setPreviewSettings(null); setIsAuthOpen(true); }}
        />
      ) : (
      <div className={`max-w-6xl mx-auto w-full px-4 sm:px-6 pt-6 sm:pt-4 pb-24 md:pb-8 flex min-h-screen flex-col`}>
        <PullToRefresh onRefresh={handleRefresh}>
        <Header
          onOpenSettings={() => setView('settings')}
          onOpenHistory={() => setIsHistoryOpen(true)}
          onOpenAuth={() => setIsAuthOpen(true)}
          onUpdate={handleUpdate}
          updateAvailable={updateAvailable}
          updateVersion={updateVersion}
          user={user}
          dayStartHour={settings.dayStartHour}
          view={view}
          onOpenStatistics={() => setView('statistics')}
          onGoDashboard={() => setView('dashboard')}
        />

        {view === 'dashboard' && (
          <section className="md:hidden mt-5 shrink-0">
            <LogInput onLog={addEntry} ai={settings} onProfileChange={updateFoodProfile} />
          </section>
        )}

        {view === 'dashboard' ? (
        <main className="mt-5 flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_21rem] gap-5 md:gap-6 lg:gap-7 items-start pb-4 md:pb-2">
          {/* Journal column: logging + today's table */}
          <div className="min-w-0 space-y-5 md:space-y-6 order-2 lg:order-none lg:h-full lg:flex lg:flex-col">
            <section className="hidden md:block shrink-0">
              <LogInput onLog={addEntry} ai={settings} onProfileChange={updateFoodProfile} />
            </section>

            <section className="lg:flex lg:flex-col lg:flex-1 lg:min-h-0">
              <SectionTitle
                kicker="Fresh from the kitchen"
                title="Today's table"
                badge={`${todaysEntries.length} ${todaysEntries.length === 1 ? 'entry' : 'entries'}`}
                aside="Tap a calorie to edit"
              />
              <TodaysLog
                entries={todaysEntries}
                onDelete={deleteEntry}
                onUpdate={updateEntry}
              />
            </section>
          </div>

          {/* Nourishment column: macros + pantry notes */}
          <aside className="min-w-0 space-y-5 md:space-y-6 order-1 lg:order-none lg:sticky lg:top-5">
            <section>
              <SectionTitle
                kicker="A little of everything"
                title="Today's nourishment"
              />
              <MacroDashboard entries={todaysEntries} targets={settings.targets} />
            </section>
            <MicronutrientPanel
              entries={todaysEntries}
              targets={settings.micronutrientTargets}
              pinned={settings.micronutrientPinned}
              disabled={settings.micronutrientDisabled}
            />
            <StatsSummary
              entries={entries}
              targets={settings.targets}
              dayStartHour={settings.dayStartHour}
            />
          </aside>
        </main>
        ) : (
          <main className="mt-5 flex-1 pb-6">
            <StatisticsView
              entries={entries}
              targets={settings.targets}
              dayStartHour={settings.dayStartHour}
              onBack={() => setView('dashboard')}
            />
          </main>
        )}

        <footer className="mt-6 pt-4 text-center shrink-0" style={{ borderTop: '1px solid var(--outlineVariant)' }}>
          <p className="text-[10px] font-semibold uppercase tracking-[.18em] flex items-center justify-center gap-2" style={{ color: 'var(--onSurfaceVariant)' }}>
            <Ornament className="w-2 h-2" style={{ color: 'var(--citrus)' }} />
            Made by Howwid with ♥
            <Ornament className="w-2 h-2" style={{ color: 'var(--citrus)' }} />
          </p>
        </footer>
        </PullToRefresh>
      </div>
      )}

      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        entries={entries}
        dayStartHour={settings.dayStartHour}
        onDelete={deleteEntry}
        onUpdate={updateEntry}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => { setIsAuthOpen(false); setAuthError(''); }}
        onAuthChange={handleAuthChange}
        externalError={authError}
      />

      {import.meta.env.DEV && <AndroidPreview />}
    </div>
  );
}

export default App;
