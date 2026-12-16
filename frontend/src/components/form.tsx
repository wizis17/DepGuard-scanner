import type { ReactNode, Ref } from 'react'

interface TextFieldProps {
  label: string
  name: string
  type?: 'text' | 'email' | 'password'
  autoComplete: string
  value: string
  onChange(value: string): void
  /** Shown under the field in the danger colour; also marks the field invalid. */
  error?: string
  /** A link or button shown after the error, e.g. "Sign in instead". */
  errorAction?: ReactNode
  /** Help such as the password rule. Hidden while an error is shown, so the rule isn't repeated. */
  hint?: string
  ref?: Ref<HTMLInputElement>
}

export function TextField({ label, name, type = 'text', autoComplete, value, onChange, error, errorAction, hint, ref }: TextFieldProps) {
  const id = `field-${name}`
  const showHint = hint && !error
  const describedBy = error ? `${id}-error` : showHint ? `${id}-hint` : undefined

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="h-11 rounded-[10px] border border-rule bg-surface px-3.5 text-ink outline-offset-0 aria-invalid:border-danger aria-invalid:ring-2 aria-invalid:ring-danger-soft"
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          <span>{error}</span> {errorAction}
        </p>
      )}
      {showHint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

interface TextAreaFieldProps {
  /** May contain markup, e.g. a muted "(optional)". */
  label: ReactNode
  name: string
  value: string
  onChange(value: string): void
  error?: string
  rows?: number
  ref?: Ref<HTMLTextAreaElement>
}

export function TextAreaField({ label, name, value, onChange, error, rows = 3, ref }: TextAreaFieldProps) {
  const id = `field-${name}`
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        name={name}
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="resize-y rounded-[10px] border border-rule bg-surface px-3.5 py-2.5 text-ink outline-offset-0 aria-invalid:border-danger aria-invalid:ring-2 aria-invalid:ring-danger-soft"
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** A problem with the whole form (not one field). Announced by screen readers. */
export function FormAlert({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm">
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-0.5">{children}</p>}
    </div>
  )
}

export function SubmitButton({ busy, children, busyLabel }: { busy: boolean; children: string; busyLabel: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="h-11 rounded-[10px] bg-action font-semibold text-action-ink transition-opacity hover:opacity-90 disabled:opacity-60"
    >
      {busy ? busyLabel : children}
    </button>
  )
}
