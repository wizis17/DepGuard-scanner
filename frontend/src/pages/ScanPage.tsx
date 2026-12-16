import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { getScan, listFindings, type Finding, type ScanDetail, type Severity } from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { primaryButton, secondaryButton } from '../components/button-styles'
import { FindingPanel } from '../components/FindingPanel'
import { FormAlert } from '../components/form'
import { SeverityBadge } from '../components/SeverityBadge'
import { formatDateTime, scanStatusLabel } from '../format'
import { linkClass } from './AuthCard'

type Load =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'ready'; scan: ScanDetail; findings: Finding[] }

type Filter = 'all' | 'critical-high' | 'direct' | 'has-fix'

/** How often the page asks for news while the scan is queued or running (guide D6). */
const SCAN_REFRESH_MS = 2000

const isFinished = (scan: ScanDetail) => scan.status === 'COMPLETED' || scan.status === 'PARTIAL'
const inProgress = (scan: ScanDetail) => scan.status === 'PENDING' || scan.status === 'RUNNING'
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The scan, and its findings once it has finished. */
async function loadScan(scanId: string, sessionEnded: () => void): Promise<Load> {
  const scan = await getScan(scanId)
  if (!scan.ok) {
    if (scan.kind === 'signed-out') sessionEnded()
    return scan.kind === 'not-found' ? { status: 'not-found' } : { status: 'failed' }
  }
  if (!isFinished(scan.value)) return { status: 'ready', scan: scan.value, findings: [] }
  const findings = await listFindings(scanId)
  if (!findings.ok) {
    if (findings.kind === 'signed-out') sessionEnded()
    return { status: 'failed' }
  }
  return { status: 'ready', scan: scan.value, findings: findings.value }
}

const TILES: { severity: Severity; label: string; border: string; text: string }[] = [
  { severity: 'CRITICAL', label: 'Critical', border: 'border-l-sev-critical', text: 'text-sev-critical' },
  { severity: 'HIGH', label: 'High', border: 'border-l-sev-high', text: 'text-sev-high' },
  { severity: 'MEDIUM', label: 'Medium', border: 'border-l-sev-medium', text: 'text-sev-medium' },
  { severity: 'LOW', label: 'Low', border: 'border-l-sev-low', text: 'text-sev-low' },
  { severity: 'UNKNOWN', label: 'Unknown', border: 'border-l-sev-unknown border-dashed', text: 'text-sev-unknown' },
]

const FILTERS: { id: Filter; label: string; keep: (f: Finding) => boolean }[] = [
  { id: 'all', label: 'All', keep: () => true },
  { id: 'critical-high', label: 'Critical and High', keep: (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH' },
  { id: 'direct', label: 'Direct only', keep: (f) => f.isDirect },
  { id: 'has-fix', label: 'Has a fix', keep: (f) => f.fixedVersion !== null },
]

function matchesSearch(finding: Finding, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [finding.packageName, `${finding.packageName}@${finding.version}`, finding.osvId, finding.summary ?? ''].some((text) =>
    text.toLowerCase().includes(q),
  )
}

function Breadcrumb({ scan }: { scan: ScanDetail }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted">
      <Link to="/projects" className="hover:text-ink hover:underline">
        Projects
      </Link>
      <span aria-hidden="true"> / </span>
      <Link to={`/projects/${encodeURIComponent(scan.projectId)}`} className="hover:text-ink hover:underline">
        {scan.projectName}
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page" className="font-semibold text-ink">
        Scan of {formatDateTime(scan.createdAt)}
      </span>
    </nav>
  )
}

function StatusPill({ scan }: { scan: ScanDetail }) {
  // Green only for a completed scan that found nothing: findings are never an all-clear.
  const clean = scan.status === 'COMPLETED' && scan.findingCount === 0
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 text-sm font-semibold ${clean ? 'border-ok/40 text-ok' : 'border-rule text-muted'}`}
    >
      {scanStatusLabel[scan.status]}
    </span>
  )
}

/** "Comes from" (wireframe 6): Direct, or the shortest chain into the project (D40). */
function ComesFrom({ finding }: { finding: Finding }) {
  if (finding.isDirect || !finding.via || finding.via.length < 2) {
    return (
      <span className="rounded border border-rule px-1.5 py-0.5 text-xs text-muted">{finding.isDirect ? 'Direct' : 'Transitive'}</span>
    )
  }
  const via = finding.via
  return (
    <span className="font-mono text-xs">
      {via.map((name, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-muted"> › </span>}
          <span className={i === via.length - 1 ? 'font-bold' : 'text-muted'}>{name}</span>
        </Fragment>
      ))}
    </span>
  )
}

function Results({ scan, findings }: { scan: ScanDetail; findings: Finding[] }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const shown = findings.filter((f) => FILTERS.find((x) => x.id === filter)!.keep(f) && matchesSearch(f, query))
  const affectedPackages = new Set(findings.map((f) => `${f.packageName}@${f.version} ${f.path ?? ''}`)).size
  const clean = Math.max(0, scan.packages.total - affectedPackages - scan.packages.unchecked)

  return (
    <>
      {scan.status === 'PARTIAL' && (
        <div role="note" aria-label="Partial scan" className="grid gap-1 rounded-xl border border-rule bg-surface-2 px-5 py-4">
          <p className="font-bold">Partial scan</p>
          {scan.packages.unchecked > 0 && (
            <p className="text-sm">
              {plural(scan.packages.unchecked, "package couldn't be checked", "packages couldn't be checked")}: OSV gave no usable answer, so
              they are not shown as clean.
            </p>
          )}
          {scan.packages.skipped > 0 && (
            <p className="text-sm">
              {plural(scan.packages.skipped, 'lockfile entry was skipped', 'lockfile entries were skipped')} (for example, packages not from
              the npm registry).
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {TILES.map((tile) => (
          <div
            key={tile.severity}
            role="group"
            aria-label={tile.label}
            className={`grid gap-1 rounded-xl border border-rule border-l-4 bg-surface px-4 py-3 ${tile.border}`}
          >
            <span className={`text-2xl font-extrabold ${tile.text}`}>{scan.severityCounts[tile.severity]}</span>
            <span className="text-sm font-semibold">{tile.label}</span>
          </div>
        ))}
        <div role="group" aria-label="Packages scanned" className="col-span-2 grid gap-1 rounded-xl border border-rule bg-surface px-4 py-3 sm:col-span-1">
          <span className="text-2xl font-extrabold">{scan.packages.total}</span>
          <span className="text-sm font-semibold">Packages scanned</span>
          <span className="text-xs text-muted">{`${scan.packages.direct} direct, ${scan.packages.total - scan.packages.direct} transitive`}</span>
        </div>
      </div>

      {findings.length === 0 ? (
        <p className="rounded-xl border border-rule bg-surface px-5 py-4">
          {scan.status === 'COMPLETED'
            ? `No known advisories for these ${scan.packages.total} packages.`
            : 'No known advisories in the packages that could be checked.'}
        </p>
      ) : (
        <section aria-label="Findings list" className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search package or advisory"
              placeholder="Search package or advisory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 basis-full rounded-lg border border-rule bg-surface px-3 py-2 text-sm sm:max-w-sm sm:flex-1 sm:basis-auto"
            />
            {FILTERS.map((option) => {
              const count = findings.filter(option.keep).length
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={filter === option.id}
                  onClick={() => setFilter(option.id)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    filter === option.id ? 'border-ink font-semibold text-ink' : 'border-rule text-muted hover:text-ink'
                  }`}
                >
                  {`${option.label} ${count}`}
                </button>
              )
            })}
          </div>

          {shown.length === 0 ? (
            <p className="rounded-xl border border-rule bg-surface px-5 py-4 text-muted">No findings match.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-rule bg-surface">
              {/* One table; below md its rows stack as cards (wireframe 6, phone), so each finding is in the page once. */}
              <table className="block w-full text-left md:table">
                <caption className="sr-only">Findings</caption>
                <thead className="hidden border-b border-rule text-sm text-muted md:table-header-group">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Severity
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Package
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Advisory
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Comes from
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Fixed in
                    </th>
                  </tr>
                </thead>
                <tbody className="block md:table-row-group">
                  {shown.map((finding) => (
                    <tr key={finding.id} className="grid gap-1 border-b border-rule px-4 py-3 last:border-b-0 md:table-row md:px-0 md:py-0">
                      <td className="md:px-4 md:py-3">
                        <SeverityBadge severity={finding.severity} />
                      </td>
                      <td className="font-mono text-sm md:px-4 md:py-3">
                        {/* Opens the finding panel (12.2); the URL keeps ?finding= so it can be linked. */}
                        <Link to={{ search: `?finding=${encodeURIComponent(finding.id)}` }} className="hover:underline">
                          {finding.packageName}@{finding.version}
                        </Link>
                      </td>
                      <td className="md:px-4 md:py-3">
                        <span className="block font-mono text-xs text-muted">{finding.osvId}</span>
                        {finding.summary && <span className="block text-sm">{finding.summary}</span>}
                      </td>
                      <td className="md:px-4 md:py-3">
                        <ComesFrom finding={finding} />
                      </td>
                      <td className="text-sm md:px-4 md:py-3">
                        <span className="text-muted md:hidden">Fixed in </span>
                        {finding.fixedVersion ? <span className="font-mono">{finding.fixedVersion}</span> : <span className="text-muted">Not provided</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-sm text-muted">
            {`${plural(findings.length, 'finding', 'findings')} in ${plural(affectedPackages, 'package', 'packages')}. ${plural(
              clean,
              'package has',
              'packages have',
            )} no known advisory.`}
          </p>
        </section>
      )}
    </>
  )
}

/** /scans/:scanId — the scan while it runs (wireframe 5, status only, D38), then its results (wireframe 6, tracker 12.1). */
export function ScanPage() {
  const { scanId = '' } = useParams()
  const { sessionEnded } = useAuth()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [params, setParams] = useSearchParams()
  const findingId = params.get('finding')
  const closeFinding = useCallback(() => setParams({}), [setParams])

  useEffect(() => {
    let current = true
    void loadScan(scanId, sessionEnded).then((next) => {
      if (current) setLoad(next)
    })
    return () => {
      current = false
    }
  }, [scanId, sessionEnded])

  // While the scan is queued or running, ask again every 2 s; stop once it has finished.
  const running = load.status === 'ready' && inProgress(load.scan)
  useEffect(() => {
    if (!running) return
    let current = true
    let asking = false
    const timer = setInterval(async () => {
      if (asking) return
      asking = true
      const next = await loadScan(scanId, sessionEnded)
      asking = false
      // A refresh that fails keeps what is shown; the next one tries again.
      if (current && next.status === 'ready') setLoad(next)
    }, SCAN_REFRESH_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [running, scanId, sessionEnded])

  if (load.status === 'loading') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <p role="status" className="text-muted">
          Loading scan…
        </p>
      </main>
    )
  }

  if (load.status === 'not-found') {
    return (
      <main className="mx-auto grid max-w-3xl gap-3 px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-extrabold tracking-tight">Scan not found</h1>
        <p className="text-muted">It may have been deleted with its project, or the link is wrong.</p>
        <Link to="/projects" className={linkClass}>
          Back to projects
        </Link>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-10 sm:px-6">
        <FormAlert title="Can't load this scan.">Check your connection and try again.</FormAlert>
        <div>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setLoad({ status: 'loading' })
              void loadScan(scanId, sessionEnded).then(setLoad)
            }}
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  const { scan, findings } = load
  const projectUrl = `/projects/${encodeURIComponent(scan.projectId)}`

  if (inProgress(scan)) {
    return (
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-8 sm:px-6">
        <Breadcrumb scan={scan} />
        <h1 className="text-3xl font-extrabold tracking-tight">Scanning {scan.projectName}</h1>
        <p className="flex flex-wrap items-center gap-3">
          <StatusPill scan={scan} />
          <span role="status" className="text-muted">
            Started {formatDateTime(scan.createdAt)}. You can leave this page; the scan keeps running.
          </span>
        </p>
      </main>
    )
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6">
      <Breadcrumb scan={scan} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">{scan.projectName}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <StatusPill scan={scan} />
            <span>{formatDateTime(scan.createdAt)}</span>
            <span>Advisory data from OSV, fetched at scan time</span>
          </p>
        </div>
        <Link to={projectUrl} className={primaryButton}>
          New scan
        </Link>
      </div>

      {scan.status === 'FAILED' ? (
        <div className="grid gap-3 rounded-xl border border-rule bg-surface px-5 py-4">
          <p className="font-bold">The scan stopped</p>
          <p>{scan.errorMessage ?? 'The scan could not finish.'}</p>
          <Link to={projectUrl} className={linkClass}>
            Upload the lockfile again
          </Link>
        </div>
      ) : (
        <Results scan={scan} findings={findings} />
      )}
      {findingId && isFinished(scan) && (
        <FindingPanel findingId={findingId} projectName={scan.projectName} onClose={closeFinding} sessionEnded={sessionEnded} />
      )}
    </main>
  )
}
