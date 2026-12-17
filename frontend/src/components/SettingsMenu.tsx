import { useEffect, useId, useRef, useState } from 'react'
import { ThemeSwitch } from './ThemeSwitch'

/**
 * The gear at the top of every page and the small Settings panel it opens (style guide v2 §7).
 * For now it holds the theme. It closes on Escape (focus goes back to the gear), on a click
 * outside it, or on the gear again; choosing inside it keeps it open.
 */
export function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const gear = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      gear.current?.focus()
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !gear.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return (
    <div className="relative">
      <button
        ref={gear}
        type="button"
        aria-label="Settings"
        aria-expanded={open}
        aria-controls={panelId}
        title="Settings"
        onClick={() => setOpen((now) => !now)}
        className={`grid size-9 place-items-center rounded-[10px] border border-rule text-ink hover:bg-sunken ${open ? 'bg-sunken' : 'bg-surface'}`}
      >
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </button>

      {open && (
        <div
          ref={panel}
          id={panelId}
          className="absolute top-11 right-0 z-40 grid w-64 gap-3 rounded-2xl border border-rule bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(28_27_25/12%)] dark:shadow-none"
        >
          <p className="text-sm font-semibold">Settings</p>
          <div className="grid gap-1.5">
            <p aria-hidden="true" className="text-[13px] text-muted">
              Theme
            </p>
            <ThemeSwitch />
          </div>
        </div>
      )}
    </div>
  )
}
