import type { ReactNode } from 'react'
import { useTheme, type ThemeChoice } from '../theme'

const OPTIONS: { value: ThemeChoice; label: string; icon: ReactNode }[] = [
  {
    value: 'system',
    label: 'System',
    icon: (
      <>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </>
    ),
  },
  {
    value: 'light',
    label: 'Light',
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  { value: 'dark', label: 'Dark', icon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /> },
]

/** System / Light / Dark, shown in the Settings panel behind the gear (SettingsMenu). */
export function ThemeSwitch() {
  const [choice, choose] = useTheme()
  return (
    <div role="group" aria-label="Theme" className="flex w-full rounded-full bg-sunken p-0.5">
      {OPTIONS.map((option) => {
        const on = choice === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => choose(option.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-medium h-7 flex-1 px-2 ${on ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(28_27_25/12%)] dark:shadow-none' : 'text-muted hover:text-ink'}`}
          >
            <svg viewBox="0 0 24 24" className="size-3.5 flex-none" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              {option.icon}
            </svg>
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
