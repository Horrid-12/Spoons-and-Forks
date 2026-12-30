import type { ReactNode } from 'react';

export const cardClass =
  'rounded-[10px] border p-4 sm:p-5 flex flex-col gap-4';

export const cardStyle: React.CSSProperties = {
  backgroundColor: 'var(--card)',
  borderColor: 'var(--outlineVariant)',
  color: 'var(--onSurface)',
};

export const subtleRowStyle: React.CSSProperties = {
  backgroundColor: 'var(--surfaceContainerLow)',
  borderColor: 'var(--outlineVariant)',
};

export const inputShellClass =
  'settings-input-shell flex items-center rounded-[6px] border transition-colors min-h-[44px] sm:min-h-[38px]';

export const inputShellStyle: React.CSSProperties = {
  backgroundColor: 'var(--surfaceContainerLowest)',
  borderColor: 'var(--outlineVariant)',
  color: 'var(--onSurface)',
};

export const plainInputClass =
  'settings-focus w-full rounded-[6px] border px-3 py-2 text-sm transition-colors min-h-[44px] sm:min-h-[38px]';

interface SettingsCardProps {
  id: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}

export const SettingsCard = ({ id, title, subtitle, action, children }: SettingsCardProps) => (
  <section aria-labelledby={id} className={cardClass} style={cardStyle}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <h3 id={id} className="text-base font-semibold leading-snug" style={{ color: 'var(--onSurface)' }}>
          {title}
        </h3>
        {subtitle && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--onSurfaceVariant)' }}>
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
    {children}
  </section>
);

interface SettingsSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

export const SettingsSwitch = ({ checked, onToggle, ariaLabel, disabled }: SettingsSwitchProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onToggle}
    className="settings-focus relative inline-flex h-6 w-11 sm:h-5 sm:w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 cursor-pointer"
    style={{
      backgroundColor: checked
        ? 'var(--primary)'
        : 'color-mix(in srgb, var(--card), var(--onSurface) 18%)',
    }}
  >
    <span
      aria-hidden="true"
      className={`inline-block h-5 w-5 sm:h-4 sm:w-4 rounded-full transition-transform ${
        checked ? 'translate-x-5 sm:translate-x-4' : 'translate-x-0'
      }`}
      style={{
        backgroundColor: checked ? 'var(--onPrimary)' : 'var(--card)',
        border: checked ? 'none' : '1px solid var(--outlineVariant)',
      }}
    />
  </button>
);
