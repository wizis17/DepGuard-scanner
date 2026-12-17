import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  compareScans,
  getHistory,
  getProject,
  type ChangedFinding,
  type HistoryRow,
  type ScanComparison,
} from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { card, pageSummary, pageTitle, primaryButton, secondaryButton } from '../components/button-styles'
import { FormAlert } from '../components/form'
import { SeverityBadge } from '../components/SeverityBadge'
import { formatDateTime, scanStatusLabel } from '../format'
import { useCurrentProject } from '../components/current-project'
import { linkClass } from './AuthCard'

type Load =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'ready'; name: string; scans: HistoryRow[] }

type Comparison = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; result: ScanComparison }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

async function loadComparison(scanId: string, withScanId: string, sessionEnded: () => void): Promise<Comparison> {
  const result = await compareScans(scanId, withScanId)
  if (result.ok) return { status: 'ready', result: result.value }
  if (result.kind === 'signed-out') sessionEnded()
  return { status: 'failed' }
}

/** Why a finding changed, in words (wireframe 8). */
function reasonText({ reason, otherVersions }: ChangedFinding): string {
  switch (reason) {
    case 'added':
      return 'New in the lockfile since the earlier scan.'
    case 'removed':
      return 'No longer in the lockfile.'
    case 'version-changed':
      return `Changed to ${otherVersions.join(', ')}.`
    case 'same-version':
      return 'Same package version; the advisory no longer lists it.'
    case 'not-checked-before':
      return "Same version, but the earlier scan couldn't check it, so it may only have been missed then."
    case 'not-checked-now':
      return "Couldn't be checked in this scan, so it may still be there."
  }
}

/** For new findings the version change reads the other way round. */
function newReasonText(finding: ChangedFinding): string {
  if (finding.reason === 'version-changed') return `Changed from ${finding.otherVersions.join(', ')}.`
  if (finding.reason === 'same-version') return 'Same package version as before; the advisory data changed since the earlier scan.'
  return reasonText(finding)
}

function FindingList({ label, findings, explain }: { label: string; findings: ChangedFinding[]; explain: (f: ChangedFinding) => string }) {
  if (findings.length === 0) return <p className="px-4 py-3 text-sm text-muted">None</p>
  return (
    <ul aria-label={label}>
      {findings.map((finding) => (
        <li key={`${finding.packageName} ${finding.osvId}`} className="grid gap-1 border-t border-rule px-4 py-3 first:border-t-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SeverityBadge severity={finding.severity} />
            <span className="font-mono text-sm">
              {finding.packageName}@{finding.versions.join(', ')}
            </span>
            <span className="font-mono text-xs text-muted">{finding.osvId}</span>
          </span>
          <span className="text-sm text-muted">{explain(finding)}</span>
        </li>
      ))}
    </ul>
  )
}

function ChangeColumn({
  title,
  count,
  label,
  findings,
  explain,
}: {
  title: string
  count: string
  label: string
  findings: ChangedFinding[]
  explain: (f: ChangedFinding) => string
}) {
  return (
    <div className={`${card} overflow-hidden`}>
      <h3 className="flex justify-between border-b border-rule px-4 py-3 font-bold">
        <span>{title}</span>
        <span className="text-sm font-semibold tabular-nums">{count}</span>
      </h3>
      <FindingList label={label} findings={findings} explain={explain} />
    </div>
  )
}

/** "Since previous" cell: the changes, or why there are none. */
function SincePrevious({ row }: { row: HistoryRow }) {
  if (row.status === 'PENDING' || row.status === 'RUNNING') return <span className="text-muted">{scanStatusLabel[row.status]}…</span>
  if (row.status === 'FAILED') return <span className="text-muted">—</span>
  return (
    <span className="grid gap-0.5 text-sm tabular-nums">
      {row.sincePrevious ? (
        <span className="flex flex-wrap gap-x-3">
          <span>+{row.sincePrevious.new} new</span>
          <span>−{row.sincePrevious.resolved} resolved</span>
        </span>
      ) : (
        <span className="text-muted">First scan</span>
      )}
      {row.sincePrevious && row.sincePrevious.notChecked > 0 && (
        <span className="text-muted">{plural(row.sincePrevious.notChecked, 'finding not rechecked', 'findings not rechecked')}</span>
      )}
      {row.uncheckedCount > 0 && <span className="text-muted">{plural(row.uncheckedCount, 'package not checked', 'packages not checked')}</span>}
    </span>
  )
}

/** /projects/:projectId/history — every scan, and what changed between scans (tracker 11.2, wireframe 8). */
export function HistoryPage() {
  const { projectId = '' } = useParams()
  const { sessionEnded } = useAuth()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  useCurrentProject(load.status === 'ready' ? { id: projectId, name: load.name } : null)
  const [selected, setSelected] = useState<string | null>(null)
  // Kept with the pair of scans it belongs to, so a new choice shows "Comparing…" until its answer arrives.
  const [comparison, setComparison] = useState<{ key: string; value: Comparison } | null>(null)

  const fetchHistory = useCallback(async (): Promise<Load> => {
    const [project, history] = await Promise.all([getProject(projectId), getHistory(projectId)])
    if (project.ok && history.ok) return { status: 'ready', name: project.value.name, scans: history.value }
    const failure = !project.ok ? project : !history.ok ? history : null
    if (failure?.kind === 'signed-out') sessionEnded()
    return failure?.kind === 'not-found' ? { status: 'not-found' } : { status: 'failed' }
  }, [projectId, sessionEnded])

  useEffect(() => {
    let current = true
    void fetchHistory().then((next) => {
      if (!current) return
      setLoad(next)
      // The newest scan that has an earlier one to compare with.
      if (next.status === 'ready') setSelected(next.scans.find((scan) => scan.previousScanId)?.id ?? null)
    })
    return () => {
      current = false
    }
  }, [fetchHistory])

  const pair = load.status === 'ready' ? load.scans.find((scan) => scan.id === selected) : undefined
  const baseId = pair?.previousScanId ?? null
  const pairKey = selected && baseId ? `${selected}~${baseId}` : null

  useEffect(() => {
    if (!selected || !baseId) return
    let current = true
    void loadComparison(selected, baseId, sessionEnded).then((value) => {
      if (current) setComparison({ key: `${selected}~${baseId}`, value })
    })
    return () => {
      current = false
    }
  }, [selected, baseId, sessionEnded])

  const shown: Comparison = comparison && comparison.key === pairKey ? comparison.value : { status: 'loading' }

  function retryComparison() {
    if (!selected || !baseId || !pairKey) return
    setComparison(null)
    void loadComparison(selected, baseId, sessionEnded).then((value) => setComparison({ key: pairKey, value }))
  }

  if (load.status === 'loading') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        <p role="status" className="text-muted">
          Loading scan history…
        </p>
      </main>
    )
  }

  if (load.status === 'not-found') {
    return (
      <main className="mx-auto grid max-w-6xl gap-3 px-4 py-10 sm:px-8">
        <h1 className="text-3xl font-medium tracking-tight">Project not found</h1>
        <p className="text-muted">It may have been deleted, or the link is wrong.</p>
        <Link to="/projects" className={linkClass}>
          Back to projects
        </Link>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-8">
        <FormAlert title="Can't load the scan history.">Check your connection and try again.</FormAlert>
        <div>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setLoad({ status: 'loading' })
              void fetchHistory().then(setLoad)
            }}
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  const { name, scans } = load
  const dateOf = (id: string) => formatDateTime(scans.find((scan) => scan.id === id)!.createdAt)

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-7 sm:px-8">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link to="/projects" className="hover:text-ink hover:underline">
          Projects
        </Link>
        <span aria-hidden="true"> / </span>
        <Link to={`/projects/${encodeURIComponent(projectId)}`} className="hover:text-ink hover:underline">
          {name}
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page" className="font-semibold text-ink">
          History
        </span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className={pageTitle}>Scan history</h1>
          <p className={pageSummary}>{`${plural(scans.length, 'scan', 'scans')} of ${name}`}</p>
        </div>
        <Link to={`/projects/${encodeURIComponent(projectId)}`} className={primaryButton}>
          <span aria-hidden="true">+</span> New scan
        </Link>
      </div>

      {scans.length === 0 ? (
        <p className={`${card} px-5 py-4 text-muted`}>No scans yet.</p>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-left">
            <caption className="sr-only">Scans of {name}</caption>
            <thead className="border-b border-rule text-sm text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Scan
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Findings
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Since previous
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Packages
                </th>
              </tr>
            </thead>
            <tbody>
              {scans.map((row) => {
                const isSelected = row.id === selected
                return (
                  <tr key={row.id} className={`border-b border-rule last:border-b-0 ${isSelected ? 'bg-sunken' : ''}`}>
                    <td className="px-4 py-3">
                      <span className="grid gap-1">
                        <Link to={`/scans/${encodeURIComponent(row.id)}`} className="justify-self-start hover:underline">
                          {formatDateTime(row.createdAt)}
                        </Link>
                        {row.previousScanId && (
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            className="justify-self-start text-sm font-semibold text-brand hover:underline"
                            onClick={() => setSelected(row.id)}
                          >
                            Compare with the scan before
                          </button>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${
                          row.status === 'COMPLETED' && row.findingCount === 0 ? 'bg-ok-soft text-ok' : 'bg-sunken text-muted'
                        }`}
                      >
                        {scanStatusLabel[row.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{row.status === 'COMPLETED' || row.status === 'PARTIAL' ? row.findingCount : '—'}</td>
                    <td className="px-4 py-3">
                      <SincePrevious row={row} />
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.packageCount}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {pair && baseId && (
        <section aria-labelledby="compare-title" className="grid gap-3">
          <h2 id="compare-title" className="font-bold">
            {dateOf(pair.id)} compared with {dateOf(baseId)}
          </h2>
          {shown.status === 'loading' && (
            <p role="status" className="text-muted">
              Comparing…
            </p>
          )}
          {shown.status === 'failed' && (
            <div className="grid gap-3">
              <FormAlert title="Can't load this comparison.">Check your connection and try again.</FormAlert>
              <div>
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={retryComparison}
                >
                  Try again
                </button>
              </div>
            </div>
          )}
          {shown.status === 'ready' && (
            <>
              {shown.result.base.status === 'PARTIAL' && (
                <p className="text-sm text-muted">
                  The earlier scan was partial: some packages weren't checked then, so a few "new" findings may only have been missed
                  before.
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <ChangeColumn
                  title="New"
                  count={`+${shown.result.new.length}`}
                  label="New findings"
                  findings={shown.result.new}
                  explain={newReasonText}
                />
                <ChangeColumn
                  title="Resolved"
                  count={`−${shown.result.resolved.length}`}
                  label="Resolved findings"
                  findings={shown.result.resolved}
                  explain={reasonText}
                />
              </div>
              {shown.result.notChecked.length > 0 && (
                <ChangeColumn
                  title="Not checked in this scan"
                  count={String(shown.result.notChecked.length)}
                  label="Not checked in this scan"
                  findings={shown.result.notChecked}
                  explain={reasonText}
                />
              )}
            </>
          )}
        </section>
      )}
    </main>
  )
}
