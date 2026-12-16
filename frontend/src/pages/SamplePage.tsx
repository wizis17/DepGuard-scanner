import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { FindingPanel } from '../components/FindingPanel'
import { ScanResults } from '../components/ScanResults'
import { formatDateTime } from '../format'
import { sampleFinding, sampleReport } from '../sample/sample-report'
import { linkClass } from './AuthCard'

const { scan, findings } = sampleReport
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * /sample — the public sample report (tracker 12.3, wireframe 1): the results page with a stored
 * real scan, so visitors can see DepGuard without an account. Same tiles, filters, table and
 * finding panel as /scans/:scanId; nothing is asked from the API.
 */
export function SamplePage() {
  const { state, sessionEnded } = useAuth()
  const [params, setParams] = useSearchParams()
  const findingId = params.get('finding')
  const closeFinding = useCallback(() => setParams({}), [setParams])
  const start = state.status === 'signed-in' ? '/projects' : '/sign-up'

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6">
      <div role="note" aria-label="Sample report" className="grid gap-1 rounded-xl border border-rule bg-brand-soft px-5 py-4">
        <p className="font-bold">Sample report</p>
        <p className="text-sm">
          This is a demo project made for this sample, not anyone's data: a small Express API's lockfile, scanned by DepGuard on{' '}
          {day.format(new Date(scan.createdAt))} with real advisory data from OSV. Newer advisories may exist since then.{' '}
          <Link to={start} className={linkClass}>
            Scan your own lockfile
          </Link>
        </p>
      </div>

      <div className="grid gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">{scan.projectName}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span className="rounded-full border border-rule px-2.5 py-0.5 text-sm font-semibold">Completed</span>
          <span>{formatDateTime(scan.createdAt)}</span>
          <span>Advisory data from OSV, fetched at scan time</span>
        </p>
      </div>

      <ScanResults scan={scan} findings={findings} />

      {findingId && (
        <FindingPanel
          findingId={findingId}
          projectName={scan.projectName}
          onClose={closeFinding}
          sessionEnded={sessionEnded}
          fetchFinding={sampleFinding}
        />
      )}
    </main>
  )
}
