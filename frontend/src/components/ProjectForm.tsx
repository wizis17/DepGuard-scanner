import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { ApiFailure, ProjectInput } from '../api/projects'
import { primaryButton } from './button-styles'
import { byField } from './field-errors'
import { FormAlert, TextAreaField, TextField } from './form'

interface ProjectFormProps {
  initial?: ProjectInput
  submitLabel: string
  busyLabel: string
  /** Resolves to null on success, or why it failed (shown in the form). */
  onSubmit(values: ProjectInput): Promise<ApiFailure | null>
  /** Extra buttons next to the submit button, e.g. Cancel. */
  children?: ReactNode
}

/** Name and description of a project; used to create one and to edit one. */
export function ProjectForm({ initial = { name: '', description: '' }, submitLabel, busyLabel, onSubmit, children }: ProjectFormProps) {
  const [values, setValues] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ApiFailure | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLTextAreaElement>(null)

  const errors = failure?.kind === 'invalid' ? byField(failure.details) : {}

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const result = await onSubmit(values)
    setBusy(false)
    setFailure(result)
    if (result?.kind === 'invalid') {
      const fields = byField(result.details)
      ;(fields.name ? nameRef : fields.description ? descriptionRef : null)?.current?.focus()
    }
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {failure?.kind === 'unavailable' && (
        <FormAlert title="Can't reach DepGuard.">Nothing was saved. Check your connection and try again.</FormAlert>
      )}
      {failure?.kind === 'not-found' && (
        <FormAlert title="This project no longer exists.">It may have been deleted in another tab.</FormAlert>
      )}

      <TextField
        ref={nameRef}
        label="Project name"
        name="name"
        autoComplete="off"
        value={values.name}
        onChange={(name) => setValues((v) => ({ ...v, name }))}
        error={errors.name}
      />
      <TextAreaField
        ref={descriptionRef}
        label={
          <>
            Description <span className="font-normal text-muted">(optional)</span>
          </>
        }
        name="description"
        value={values.description}
        onChange={(description) => setValues((v) => ({ ...v, description }))}
        error={errors.description}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? busyLabel : submitLabel}
        </button>
        {children}
      </div>
    </form>
  )
}
