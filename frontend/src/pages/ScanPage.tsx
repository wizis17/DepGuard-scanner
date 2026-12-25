import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { downloadReport, getScan, listFindings, rescan, TOO_MANY_SCANS, type Finding, type ReportFormat, type ScanDetail } from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { card, pageSummary, pageTitle, primaryButton, secondaryButton } from '../components/button-styles'
import { useCurrentProject } from '../components/current-project'
import { ExportMenu } from '../components/ExportMenu'
import { FindingPanel } from '../components/FindingPanel'
import { FormAlert } from '../components/form'
import { ScanResults } from '../components/ScanResults'
import { ScanSourceLine } from '../components/ScanSourceLine'
import { attentionLine } from '../scan-summary'
import { formatDateTime, scanStatusLabel } from '../format'
import { saveFile } from '../save-file'
import { linkClass } from './AuthCard'

type Load =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'ready'; scan: ScanDetail; findings: Finding[] }

/** How often the page asks for news while the scan is queued or running (guide D6). */
const SCAN_REFRESH_MS = 2000

const isFinished = (scan: ScanDetail) => scan.status === 'COMPLETED' || scan.status === 'PARTIAL'
const inProgress = (scan: ScanDetail) => scan.status === 'PENDING' || scan.status === 'RUNNING'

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

function Breadcrumb({ scan }: { scan: ScanDetail }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[13px] text-muted">
      <Link to="/projects" className="hover:text-ink hover:underline">
        Projects
      </Link>
      <span aria-hidden="true"> / </span>
      <Link to={`/projects/${encodeURIComponent(scan.projectId)}`} className="hover:text-ink hover:underline">
        {scan.projectName}
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page" className="font-medium text-ink">
        Scan of {formatDateTime(scan.createdAt)}
      </span>
    </nav>
  )
}

function StatusPill({ scan }: { scan: ScanDetail }) {
  // Green only for a completed scan that found nothing: findings are never an all-clear.
  const clean = scan.status === 'COMPLETED' && scan.findingCount === 0
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${clean ? 'bg-ok-soft text-ok' : 'bg-sunken text-muted'}`}>
      {scanStatusLabel[scan.status]}
    </span>
  )
}

/** The page's main action once a scan has ended (style guide §7): the dark button. */
function ScanAgainButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button type="button" className={primaryButton} disabled={busy} onClick={onClick}>
      {busy ? 'Starting…' : 'Scan again'}
    </button>
  )
}

/** Breadcrumb on the left, the page's main action on the right (style guide §7). */
function TopRow({ scan, action }: { scan: ScanDetail; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Breadcrumb scan={scan} />
      <div className="ml-auto">{action}</div>
    </div>
  )
}

const reportFailure = {
  'not-found': 'This scan no longer exists.',
  conflict: 'The report is available once the scan has finished.',
  unavailable: "Can't download the report. Check your connection and try again.",
  'too-many': 'Too many reports in a short time. Wait a minute and try again.',
} as const

const scanAgainFailure = {
  'not-found': 'This scan no longer exists.',
  conflict: "This scan hasn't finished yet. Wait for it to end, then scan again.",
  unavailable: "Can't start the scan. Check your connection and try again.",
  'too-many': TOO_MANY_SCANS,
} as const

/** /scans/:scanId — the scan while it runs (wireframe 5, status only, D38), then its results (wireframe 6, tracker 12.1). */
export function ScanPage() {
  const { scanId = '' } = useParams()
  const { sessionEnded } = useAuth()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [params, setParams] = useSearchParams()
  const findingId = params.get('finding')
  const closeFinding = useCallback(() => setParams({}), [setParams])
  const navigate = useNavigate()
  // "Scan again" (tracker 12.4, D39): a new scan of this scan's saved packages, followed on its own page.
  // Kept with the scan it is about, so it isn't shown on the page of another scan.
  const [attempt, setAttempt] = useState<{ scanId: string; busy: boolean; error: string | null }>({ scanId: '', busy: false, error: null })
  const again = attempt.scanId === scanId ? attempt : { busy: false, error: null }
  const scanAgain = useCallback(async () => {
    setAttempt({ scanId, busy: true, error: null })
    const result = await rescan(scanId)
    if (result.ok) return navigate(`/scans/${encodeURIComponent(result.value.id)}`)
    if (result.kind === 'signed-out') return sessionEnded()
    setAttempt({ scanId, busy: false, error: result.kind === 'invalid' ? scanAgainFailure.unavailable : scanAgainFailure[result.kind] })
  }, [scanId, navigate, sessionEnded])
  // The report download (tracker 13.2), kept with its scan like "Scan again".
  const [exporting, setExporting] = useState<{ scanId: string; busy: ReportFormat | null; error: string | null }>({ scanId: '', busy: null, error: null })
  const report = exporting.scanId === scanId ? exporting : { busy: null, error: null }
  const download = useCallback(
    async (format: ReportFormat) => {
      setExporting({ scanId, busy: format, error: null })
      const result = await downloadReport(scanId, format)
      if (result.ok) {
        saveFile(result.value.blob, result.value.filename)
        return setExporting({ scanId, busy: null, error: null })
      }
      if (result.kind === 'signed-out') return sessionEnded()
      setExporting({ scanId, busy: null, error: result.kind === 'invalid' ? reportFailure.unavailable : reportFailure[result.kind] })
    },
    [scanId, sessionEnded],
  )
  // The sidebar shows this scan's project (style guide §7).
  useCurrentProject(load.status === 'ready' ? { id: load.scan.projectId, name: load.scan.projectName } : null)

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
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        <p role="status" className="text-muted">
          Loading scan…
        </p>
      </main>
    )
  }

  if (load.status === 'not-found') {
    return (
      <main className="mx-auto grid max-w-6xl gap-3 px-4 py-10 sm:px-8">
        <h1 className="text-3xl font-medium tracking-tight">Scan not found</h1>
        <p className="text-muted">It may have been deleted with its project, or the link is wrong.</p>
        <Link to="/projects" className={linkClass}>
          Back to projects
        </Link>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-8">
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
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-7 sm:px-8">
        <TopRow scan={scan} />
        <div>
          <h1 className={pageTitle}>Scanning {scan.projectName}</h1>
          <p className={`${pageSummary} flex flex-wrap items-center gap-3`}>
            <StatusPill scan={scan} />
            <span role="status">Started {formatDateTime(scan.createdAt)}. You can leave this page; the scan keeps running.</span>
          </p>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-7 px-4 py-7 sm:px-8">
      <TopRow
        scan={scan}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {(scan.status === 'COMPLETED' || scan.status === 'PARTIAL') && <ExportMenu busy={report.busy} onDownload={download} />}
            <Link to={projectUrl} className={secondaryButton}>
              <span aria-hidden="true">+</span> New scan
            </Link>
            {scan.status !== 'FAILED' && <ScanAgainButton busy={again.busy} onClick={scanAgain} />}
          </div>
        }
      />
      {again.error && <FormAlert title="Couldn't scan again.">{again.error}</FormAlert>}
      {report.error && <FormAlert title="Couldn't download the report.">{report.error}</FormAlert>}
      <div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className={pageTitle}>{scan.projectName}</h1>
          <StatusPill scan={scan} />
        </div>
        <p className={pageSummary}>
          {formatDateTime(scan.createdAt)} · Advisory data from OSV, fetched at scan time
          {scan.status !== 'FAILED' && (
            <>
              {' · '}
              <span className="font-medium text-ink">{attentionLine(scan)}</span>
            </>
          )}
        </p>
        {/* Tracker 13.4: which repo, branch and commit a GitHub import read. */}
        {scan.source && <ScanSourceLine source={scan.source} sourceFileName={scan.sourceFileName} className="mt-1 block font-mono text-sm break-all text-muted" />}
      </div>

      {scan.status === 'FAILED' ? (
        <div className={`${card} grid gap-3 px-5 py-4`}>
          <p className="font-semibold">The scan stopped</p>
          <p>{scan.errorMessage ?? 'The scan could not finish.'}</p>
          <div className="flex flex-wrap items-center gap-4">
            <ScanAgainButton busy={again.busy} onClick={scanAgain} />
            <Link to={projectUrl} className={linkClass}>
              Upload the lockfile again
            </Link>
          </div>
        </div>
      ) : (
        <ScanResults scan={scan} findings={findings} />
      )}
      {findingId && isFinished(scan) && (
        <FindingPanel findingId={findingId} projectName={scan.projectName} onClose={closeFinding} sessionEnded={sessionEnded} />
      )}
    </main>
  )
}
