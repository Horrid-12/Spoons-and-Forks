import { Settings as SettingsIcon, Utensils, History, User, BarChart3, NotebookPen, Moon, Sun } from 'lucide-react';
import { getReadableDay, getLogicalDayString } from '../lib/dayLogic';
import type { User as UserType } from '@supabase/supabase-js';
import type { ThemeMode } from '../lib/theme';
import { CitrusIcon, CheckerStrip } from './decor';

interface HeaderProps {
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenAuth: () => void;
  onUpdate: () => void;
  updateAvailable: boolean;
  updateVersion: string;
  user: UserType | null;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  dayStartHour: number;
  view: 'dashboard' | 'statistics';
  onOpenStatistics: () => void;
  onGoDashboard: () => void;
}

export const Header = ({ onOpenSettings, onOpenHistory, onOpenAuth, onUpdate, updateAvailable, updateVersion, user, themeMode, onToggleTheme, dayStartHour, view, onOpenStatistics, onGoDashboard }: HeaderProps) => {
  const todayString = getLogicalDayString(Date.now(), dayStartHour);

  const pages = [
    { label: 'Journal', onClick: onGoDashboard, Icon: NotebookPen, active: view === 'dashboard' },
    { label: 'Statistics', onClick: onOpenStatistics, Icon: BarChart3, active: view === 'statistics' },
    { label: 'History', onClick: onOpenHistory, Icon: History, active: false },
    { label: 'Settings', onClick: onOpenSettings, Icon: SettingsIcon, active: false },
  ];

  const pageStyle = (active: boolean) => ({
    color: active ? 'var(--onPrimary)' : 'var(--primary)',
    background: active ? 'var(--primary)' : 'var(--onPrimary)',
    border: `1px solid ${active ? 'var(--primary)' : 'var(--outlineVariant)'}`,
  });

  const signInButton = (extra: string) => (
    <button onClick={onOpenAuth} className={`${extra} flex items-center justify-center`} style={pageStyle(false)} aria-label="Sign in" title="Sign in"><User className="w-4 h-4" /></button>
  );

  return (
    <header className="pt-4 sm:pt-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative w-10 h-10 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            <Utensils className="w-[18px] h-[18px]" />
            <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full flex items-center justify-center" style={{ background: 'var(--ivory)', border: '1px solid var(--outlineVariant)' }}>
              <CitrusIcon className="w-3 h-3" style={{ color: 'var(--accent)' }} />
            </span>
          </div>
          <div>
            <p className="coastal-kicker mb-0.5">A daily food journal</p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight leading-none" style={{ color: 'var(--onBackground)' }}>
              Spoons <span style={{ color: 'var(--accent)' }}>&amp;</span> Forks
            </h1>
          </div>
          {updateAvailable && (
            <button onClick={onUpdate} className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-bold rounded-md" style={{ background: 'var(--secondaryContainer)', color: 'var(--onSecondaryContainer)' }} title={`Update v${updateVersion} available`}>
              Update
            </button>
          )}
          <button onClick={onToggleTheme} className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={pageStyle(false)}
            aria-label={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={themeMode === 'dark' ? 'Light mode' : 'Dark mode'}>
            {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
        {/* Desktop controls */}
        <div className="hidden md:flex items-center gap-2">
          <div className="flex flex-col items-end mr-1">
            <span className="text-xs font-semibold" style={{ color: 'var(--onBackground)' }}>{getReadableDay(todayString)}</span>
            <span className="text-[10px] uppercase tracking-widest" style={{ color: 'var(--onSurfaceVariant)' }}>Cycle starts {String(dayStartHour).padStart(2, '0')}:00</span>
          </div>
          {pages.map(({ label, onClick, Icon, active }) => (
            <button key={label} onClick={onClick} aria-label={label} title={label} aria-current={active ? 'page' : undefined}
              className="w-9 h-9 rounded-lg flex items-center justify-center"
              style={pageStyle(active)}>
              <Icon className="w-4 h-4" />
            </button>
          ))}
          {!user && signInButton('w-9 h-9 rounded-lg')}
        </div>
      </div>
      {/* Azulejo checkerboard separator under the masthead */}
      <CheckerStrip className="h-[5px] rounded-full opacity-70" style={{ backgroundSize: '10px 10px' }} />

      {/* Mobile: page controls docked at the bottom centre */}
      <div
        className="md:hidden fixed left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 rounded-2xl px-2 py-1.5"
        style={{ bottom: '0.75rem', backgroundColor: 'var(--card)', border: '1px solid var(--outlineVariant)' }}
      >
        {pages.map(({ label, onClick, Icon, active }) => (
          <button key={label} onClick={onClick} aria-label={label} title={label} aria-current={active ? 'page' : undefined}
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={pageStyle(active)}>
            <Icon className="w-[18px] h-[18px]" />
          </button>
        ))}
        {!user && (
          <>
            <span className="w-px h-6 mx-0.5" style={{ backgroundColor: 'var(--outlineVariant)' }} aria-hidden="true" />
            {signInButton('w-10 h-10 rounded-xl')}
          </>
        )}
      </div>
    </header>
  );
};
