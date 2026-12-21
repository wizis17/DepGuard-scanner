import { useEffect, useId, useRef, useState } from 'react'
import type { ReportFormat } from '../api/projects'

const iconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

/** The formats in the menu, named in words, each with a small picture: a page and a table. */
const FORMATS: { format: ReportFormat; label: string; icon: React.ReactNode }[] = [
  {
    format: 'pdf',
    label: 'PDF report',
    icon: (
      <>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4M9 12h6M9 15.5h6M9 19h3" />
      </>
    ),
  },
  {
    format: 'csv',
    label: 'CSV (spreadsheet)',
    icon: (
      <>
        <rect x="4" y="5" width="16" height="14" rx="1.5" />
        <path d="M4 10h16M4 14.5h16M10 5v14" />
      </>
    ),
  },
]

/**
 * Tracker 13.2 (D47): one download icon that opens a small menu with the two formats. Like the
 * Settings gear, it closes on Escape (focus goes back to the button), on a click outside it, or
 * on the button again; choosing a format closes it, puts focus back on the button and starts the
 * download. While a report is being prepared the button shows a spinner, reads "Preparing…" and
 * ignores presses; it is aria-disabled rather than disabled, so keyboard focus stays on it, and a
 * status line tells screen readers what is being prepared.
 */
export function ExportMenu({ busy, onDownload }: { busy: ReportFormat | null; onDownload: (format: ReportFormat) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const name = busy ? 'Preparing…' : 'Export report'
  const preparing = FORMATS.find((f) => f.format === busy)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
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
        ref={button}
        type="button"
        aria-label={name}
        title={name}
        aria-expanded={open}
        aria-controls={panelId}
        aria-disabled={busy !== null}
        onClick={() => {
          if (busy === null) setOpen((now) => !now)
        }}
        className={`grid size-10 place-items-center rounded-[10px] border border-rule text-ink hover:bg-sunken aria-disabled:cursor-default aria-disabled:opacity-50 ${open ? 'bg-sunken' : 'bg-surface'}`}
      >
        <svg {...iconProps} className="size-[18px]">
          {busy ? (
            <path d="M12 3a9 9 0 1 0 9 9" className="origin-center motion-safe:animate-spin" />
          ) : (
            <>
              <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
              <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
            </>
          )}
        </svg>
      </button>

      {open && (
        <div
          ref={panel}
          id={panelId}
          className="absolute top-12 left-0 z-40 grid w-56 gap-1 rounded-2xl border border-rule bg-surface p-2 text-ink shadow-[0_12px_32px_rgb(28_27_25/12%)] dark:shadow-none"
        >
          {FORMATS.map(({ format, label, icon }) => (
            <button
              key={format}
              type="button"
              onClick={() => {
                setOpen(false)
                // The chosen item disappears with the panel; keep keyboard users on the button.
                button.current?.focus()
                onDownload(format)
              }}
              className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-left text-sm font-medium hover:bg-sunken"
            >
              <svg {...iconProps} className="size-[18px] flex-none text-muted">
                {icon}
              </svg>
              {label}
            </button>
          ))}
        </div>
      )}
      <p role="status" className="sr-only">
        {preparing ? `Preparing the ${preparing.label}…` : ''}
      </p>
    </div>
  )
}
