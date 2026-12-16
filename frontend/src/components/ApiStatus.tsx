import { card } from './button-styles'
import { useEffect, useState } from 'react'
import { checkHealth, type HealthResult, type ServiceState } from '../api/health'

interface RowProps {
  state: ServiceState
  label: string
  hint?: { text: string; command: string }
}

const dotColour: Record<ServiceState, string> = {
  up: 'bg-ok',
  down: 'bg-sev-critical',
  unknown: 'bg-muted',
}

function StatusRow({ state, label, hint }: RowProps) {
  return (
    <li className="flex gap-3 border-b border-rule px-5 py-4 last:border-b-0">
      <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${dotColour[state]}`} aria-hidden="true" />
      <div className="grid gap-1">
        <span className="font-semibold">{label}</span>
        {hint && (
          <span className="text-sm text-muted">
            {hint.text} <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ink">{hint.command}</code>
          </span>
        )}
      </div>
    </li>
  )
}

function apiRow(result: HealthResult): RowProps {
  return result.api === 'up'
    ? { state: 'up', label: 'API connected' }
    : {
        state: 'down',
        label: "Can't reach the API",
        hint: { text: 'Start the backend in another terminal:', command: 'cd backend && npm run dev' },
      }
}

function databaseRow(result: HealthResult): RowProps {
  if (result.database === 'up') return { state: 'up', label: 'Database connected' }
  if (result.database === 'down') {
    return {
      state: 'down',
      label: 'Database unreachable',
      hint: { text: 'Start PostgreSQL in Docker, from backend/:', command: 'npm run db:up' },
    }
  }
  return { state: 'unknown', label: 'Database status unknown until the API answers' }
}

/** Shows whether the backend API and its database are reachable (guide §15 health endpoints). */
export function ApiStatus() {
  const [result, setResult] = useState<HealthResult | null>(null)

  // `null` means a check is running. The first check starts on mount.
  useEffect(() => {
    let current = true
    void checkHealth().then((next) => {
      if (current) setResult(next)
    })
    return () => {
      current = false
    }
  }, [])

  function checkAgain() {
    setResult(null)
    void checkHealth().then(setResult)
  }

  return (
    <section aria-labelledby="status-title" className={`${card} overflow-hidden`}>
      <header className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3.5">
        <h2 id="status-title" className="font-bold">
          System status
        </h2>
        <button
          type="button"
          onClick={checkAgain}
          disabled={result === null}
          className="h-9 rounded-lg border border-rule bg-surface px-3.5 text-sm font-semibold disabled:opacity-50"
        >
          Check again
        </button>
      </header>

      <div aria-live="polite">
        {result === null ? (
          <p className="px-5 py-4 text-muted">Checking the API…</p>
        ) : (
          <ul>
            <StatusRow {...apiRow(result)} />
            <StatusRow {...databaseRow(result)} />
          </ul>
        )}
      </div>
    </section>
  )
}
