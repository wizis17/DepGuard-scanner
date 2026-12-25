import { useId, useRef, useState, type DragEvent } from 'react'
import { startScan, TOO_MANY_SCANS, type ScanSummary, type ScanWarning } from '../api/projects'
import { formatFileSize } from '../format'
import { checkChosenFile, LOCKFILE_V1_NEEDS_MANIFEST, type Slot } from '../scan-files'
import { primaryButton } from './button-styles'
import { FormAlert } from './form'

const slots: Record<Slot, { title: string; tag: string }> = {
  lockfile: { title: 'package-lock.json', tag: 'Required' },
  manifest: { title: 'package.json', tag: 'Optional' },
}

/** What the browser's check found for a chosen file, for the line under its name. */
type Checked = { status: 'checking' } | { status: 'done'; lockfileVersion: number | null }

interface ScanUploadProps {
  projectId: string
  onQueued(scan: ScanSummary): void
  onSignedOut(): void
  onProjectGone(): void
}

/** The two file cards and "Start scan" from wireframe 4 (tracker 6.2, 6.3). */
export function ScanUpload({ projectId, onQueued, onSignedOut, onProjectGone }: ScanUploadProps) {
  const [files, setFiles] = useState<Record<Slot, File | null>>({ lockfile: null, manifest: null })
  const [checked, setChecked] = useState<Partial<Record<Slot, Checked>>>({})
  const [errors, setErrors] = useState<Partial<Record<Slot, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [queued, setQueued] = useState(false)
  const [warnings, setWarnings] = useState<ScanWarning[]>([])
  const warningsTitle = useId()
  const cards = useRef<Partial<Record<Slot, HTMLDivElement | null>>>({})
  // The file each card shows now. A check that finishes for an older file is ignored.
  const latest = useRef<Partial<Record<Slot, File | null>>>({})

  async function choose(slot: Slot, file: File | null) {
    latest.current[slot] = file
    setFiles((current) => ({ ...current, [slot]: file }))
    setErrors((current) => ({ ...current, [slot]: undefined }))
    setChecked((current) => ({ ...current, [slot]: file ? { status: 'checking' } : undefined }))
    setFormError(null)
    setQueued(false)
    setWarnings([])
    if (!file) return

    const result = await checkChosenFile(slot, file)
    if (latest.current[slot] !== file) return
    setChecked((current) => ({ ...current, [slot]: { status: 'done', lockfileVersion: result.ok ? result.lockfileVersion : null } }))
    if (!result.ok) setErrors((current) => ({ ...current, [slot]: result.message }))
  }

  async function submit() {
    setQueued(false)
    setWarnings([])
    setFormError(null)
    if (!files.lockfile) {
      setErrors((current) => ({ ...current, lockfile: 'Choose your package-lock.json file.' }))
      cards.current.lockfile?.focus()
      return
    }
    const lockfileCheck = checked.lockfile
    if (!files.manifest && lockfileCheck?.status === 'done' && lockfileCheck.lockfileVersion === 1) {
      setErrors((current) => ({ ...current, manifest: LOCKFILE_V1_NEEDS_MANIFEST }))
      cards.current.manifest?.focus()
      return
    }
    setBusy(true)
    const result = await startScan(projectId, { lockfile: files.lockfile, manifest: files.manifest })
    setBusy(false)

    if (result.ok) {
      latest.current = {}
      setFiles({ lockfile: null, manifest: null })
      setChecked({})
      setErrors({})
      setQueued(true)
      setWarnings(result.value.warnings)
      onQueued(result.value.scan)
      return
    }
    if (result.kind === 'signed-out') return onSignedOut()
    if (result.kind === 'not-found') return onProjectGone()
    if (result.kind === 'too-many') return setFormError(TOO_MANY_SCANS)
    if (result.kind !== 'invalid') return setFormError("Can't reach DepGuard.") // unavailable (an upload has no 409)

    const next: Partial<Record<Slot, string>> = {}
    for (const { field, message } of result.details) {
      if (field === 'lockfile' || field === 'manifest') next[field] ??= message
      else setFormError(message)
    }
    setErrors(next)
    const first = (['lockfile', 'manifest'] as const).find((slot) => next[slot])
    if (first) cards.current[first]?.focus()
  }

  const hasError = Object.values(errors).some(Boolean)
  const checking = Object.values(checked).some((c) => c?.status === 'checking')

  return (
    <section aria-labelledby="upload-title" className="grid gap-4">
      <h2 id="upload-title" className="sr-only">
        Start a scan
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {(['lockfile', 'manifest'] as const).map((slot) => (
          <FileCard
            key={slot}
            slot={slot}
            file={files[slot]}
            checked={checked[slot]}
            error={errors[slot]}
            disabled={busy}
            cardRef={(el) => {
              cards.current[slot] = el
            }}
            onChoose={(file) => choose(slot, file)}
          />
        ))}
      </div>

      {formError && (
        <FormAlert title={formError}>
          {formError === "Can't reach DepGuard." ? 'Nothing was uploaded. Check your connection and try again.' : null}
        </FormAlert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">JSON files only, up to 5 MB each. Files are read, never installed or run.</p>
        <button type="button" className={primaryButton} disabled={busy || hasError || checking} onClick={submit}>
          {busy ? 'Uploading…' : 'Start scan'}
        </button>
      </div>
      <p role="status" className="text-sm font-semibold text-ok empty:hidden">
        {queued ? 'Scan queued. It is listed under Recent scans.' : ''}
      </p>
      {warnings.length > 0 && (
        // Not an error: the scan was queued. Neutral colours; the severity colours are for findings.
        <div role="note" aria-labelledby={warningsTitle} className="rounded-lg border border-rule bg-surface-2 px-4 py-3 text-sm">
          <p id={warningsTitle} className="font-semibold">
            package.json and package-lock.json don't match
          </p>
          <ul className="mt-1.5 grid list-disc gap-1 pl-5">
            {warnings.map((warning) => (
              <li key={warning.message}>{warning.message}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted">
            The scan uses package-lock.json. Run npm install, then upload both files again for an up-to-date result.
          </p>
        </div>
      )}
    </section>
  )
}

interface FileCardProps {
  slot: Slot
  file: File | null
  checked: Checked | undefined
  error: string | undefined
  disabled: boolean
  cardRef(el: HTMLDivElement | null): void
  onChoose(file: File | null): void
}

function FileCard({ slot, file, checked, error, disabled, cardRef, onChoose }: FileCardProps) {
  const id = useId()
  const { title, tag } = slots[slot]
  const [dragging, setDragging] = useState(false)
  // Where focus goes after the input or the file row replaces the other one.
  const focusNext = useRef(false)
  const focusIfAsked = (el: HTMLElement | null) => {
    if (el && focusNext.current) {
      focusNext.current = false
      el.focus()
    }
  }

  function pick(next: File | null) {
    focusNext.current = true
    onChoose(next)
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.files[0]
    if (dropped && !disabled) pick(dropped)
  }

  const good = !error && checked?.status === 'done'
  const border = error ? 'border-danger/60' : good ? 'border-ok/50' : 'border-rule'
  const details =
    checked?.status === 'checking'
      ? 'Checking…'
      : checked?.lockfileVersion
        ? `${formatFileSize(file?.size ?? 0)}, lockfile version ${checked.lockfileVersion}`
        : formatFileSize(file?.size ?? 0)

  return (
    <div
      ref={cardRef}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      aria-describedby={error ? `${id}-error` : undefined}
      className={`grid content-start gap-3 rounded-xl border bg-surface p-4 outline-offset-2 sm:p-5 ${border}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={`${id}-title`} className="font-mono text-sm font-semibold whitespace-nowrap">
          {title}
        </h3>
        <span className="text-xs text-muted">{tag}</span>
      </div>

      {file ? (
        <div className="flex items-center gap-3 rounded-lg border border-rule px-3 py-2.5">
          <span
            aria-hidden="true"
            className={`grid size-8 shrink-0 place-items-center rounded-md ${
              error ? 'bg-danger-soft text-danger' : good ? 'bg-surface-2 text-ok' : 'bg-surface-2 text-muted'
            }`}
          >
            {good ? <CheckIcon /> : <DocIcon />}
          </span>
          <span className="grid min-w-0 flex-1">
            <span data-file-name className="font-mono text-sm break-all">
              {file.name}
            </span>
            <span className="text-xs text-muted">{details}</span>
          </span>
          <button
            ref={focusIfAsked}
            type="button"
            disabled={disabled}
            aria-label={`Remove ${file.name}`}
            aria-describedby={error ? `${id}-error` : undefined}
            onClick={() => pick(null)}
            className="grid size-9 shrink-0 place-items-center rounded-md border border-rule text-muted hover:text-ink disabled:opacity-50"
          >
            <CrossIcon />
          </button>
        </div>
      ) : (
        <label
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={`grid cursor-pointer place-items-center gap-1 rounded-lg border border-dashed px-3 py-5 text-center text-sm has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-brand ${
            dragging ? 'border-brand bg-brand-soft' : 'border-rule'
          }`}
        >
          <input
            ref={focusIfAsked}
            type="file"
            accept=".json,application/json"
            disabled={disabled}
            aria-label={`Choose ${title}`}
            aria-describedby={error ? `${id}-error` : undefined}
            className="sr-only"
            onChange={(event) => {
              const chosen = event.target.files?.[0]
              if (chosen) pick(chosen)
            }}
          />
          <span className="font-semibold text-brand">Choose a file</span>
          <span className="text-muted">or drop it here</span>
        </label>
      )}

      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

const iconProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

const CheckIcon = () => (
  <svg {...iconProps}>
    <path d="m3.5 8.5 3 3 6-7" />
  </svg>
)

const DocIcon = () => (
  <svg {...iconProps}>
    <path d="M9.5 1.75H4.25v12.5h7.5V4z" />
    <path d="M9.5 1.75V4h2.25" />
  </svg>
)

const CrossIcon = () => (
  <svg {...iconProps}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </svg>
)
