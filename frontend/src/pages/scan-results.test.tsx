import { act, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

type Server = ReturnType<typeof fakeServer>
type Status = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED'

const FINDINGS = [
  { severity: 'CRITICAL', packageName: 'minimist', version: '1.2.5', isDirect: false, osvId: 'GHSA-xvch-5gv4-984h', summary: 'Prototype pollution', fixedVersion: '1.2.6' },
  { severity: 'HIGH', packageName: 'lodash', version: '4.17.20', isDirect: true, osvId: 'GHSA-35jh-r3h4-6jhm', summary: 'Command injection', fixedVersion: '4.17.21' },
  { severity: 'HIGH', packageName: 'qs', version: '6.7.0', isDirect: false, osvId: 'GHSA-hrpp-h998-j3pp', summary: 'Prototype pollution', fixedVersion: '6.7.3' },
  { severity: 'MEDIUM', packageName: 'lodash', version: '4.17.20', isDirect: true, osvId: 'GHSA-29mw-wpgm-hmr9', summary: 'Regular expression denial of service', fixedVersion: '4.17.21' },
  { severity: 'UNKNOWN', packageName: 'flatmap-stream', version: '0.1.1', isDirect: false, osvId: 'MAL-2025-20690', summary: null, fixedVersion: null },
].map((f, i) => ({ id: `f${i}`, isDev: false, path: `node_modules/${f.packageName}`, affectedRange: f.fixedVersion ? `<${f.fixedVersion}` : '*', ...f }))

/** shop-api with one scan; the scan detail and findings answers are the backend's. */
function serverWith(status: Status, { findings = FINDINGS, unchecked = 0, skipped = 0, errorMessage = null as string | null } = {}) {
  const server = fakeServer({
    signedIn: true,
    projects: [{ name: 'shop-api', scans: [{ status, sourceFileName: 'package-lock.json', createdAt: '2026-12-01T14:32:00Z', completedAt: null }] }],
  })
  const projectId = server.projectIds()[0]!
  const scanId = server.scanIds(projectId)[0]!
  const state = { status, findings, unchecked }
  server.override('GET /api/scans/:id', () =>
    server.json(200, {
      scan: {
        id: scanId,
        projectId,
        projectName: 'shop-api',
        status: state.status,
        sourceFileName: 'package-lock.json',
        createdAt: '2026-12-01T14:32:00Z',
        completedAt: state.status === 'PENDING' || state.status === 'RUNNING' ? null : '2026-12-01T14:33:00Z',
        errorMessage,
        packages: { total: 142, direct: 9, unchecked: state.unchecked, skipped },
        severityCounts: {
          CRITICAL: state.findings.filter((f) => f.severity === 'CRITICAL').length,
          HIGH: state.findings.filter((f) => f.severity === 'HIGH').length,
          MEDIUM: state.findings.filter((f) => f.severity === 'MEDIUM').length,
          LOW: state.findings.filter((f) => f.severity === 'LOW').length,
          UNKNOWN: state.findings.filter((f) => f.severity === 'UNKNOWN').length,
        },
        findingCount: state.findings.length,
      },
    }),
  )
  server.override('GET /api/scans/:id/findings', () => server.json(200, { findings: state.findings }))
  /** What the backend's scan run does meanwhile. */
  const finish = (next: Status) => {
    state.status = next
  }
  return { server, projectId, scanId, finish }
}

async function openResults(scanId: string, options = {}) {
  const user = renderAt(`/scans/${scanId}`, options)
  await screen.findByRole('heading', { name: 'shop-api', level: 1 })
  return user
}

const findingsTable = () => screen.getByRole('table', { name: 'Findings' })
const rowsShown = () =>
  within(findingsTable())
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent ?? '')
const tile = (label: string) => screen.getByRole('group', { name: label })
const readsOfScan = (server: Server) => server.requests.filter((r) => /^GET \/api\/scans\/[^/?]+$/.test(r))

describe('scan results (/scans/:scanId, tracker 12.1)', () => {
  it('shows counts per severity and the findings, most severe first, with what fixes each', async () => {
    const { scanId } = serverWith('COMPLETED')
    await openResults(scanId)

    expect(within(tile('Critical')).getByText('1')).toBeInTheDocument()
    expect(within(tile('High')).getByText('2')).toBeInTheDocument()
    expect(within(tile('Medium')).getByText('1')).toBeInTheDocument()
    expect(within(tile('Low')).getByText('0')).toBeInTheDocument()
    expect(within(tile('Unknown')).getByText('1')).toBeInTheDocument()
    expect(within(tile('Packages scanned')).getByText('142')).toBeInTheDocument()
    expect(within(tile('Packages scanned')).getByText('9 direct, 133 transitive')).toBeInTheDocument()

    const rows = rowsShown()
    expect(rows).toHaveLength(5)
    expect(rows[0]).toContain('Critical')
    expect(rows[0]).toContain('minimist@1.2.5')
    expect(rows[0]).toContain('GHSA-xvch-5gv4-984h')
    expect(rows[0]).toContain('Prototype pollution')
    expect(rows[0]).toContain('Transitive')
    expect(rows[0]).toContain('1.2.6')
    expect(rows[1]).toContain('Direct')
    // Missing severity and fix are shown as such, never guessed (guide D3).
    expect(rows[4]).toContain('Unknown')
    expect(rows[4]).toContain('Not provided')

    expect(screen.getByText('5 findings in 4 packages. 138 packages have no known advisory.')).toBeInTheDocument()
    expect(screen.getByText('Completed')).not.toHaveClass('text-ok')
  })

  it('filters by severity group, direct packages and available fixes, and searches packages and advisories', async () => {
    const { scanId } = serverWith('COMPLETED')
    const user = await openResults(scanId)

    await user.click(screen.getByRole('button', { name: 'Critical and High 3' }))
    expect(rowsShown()).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Critical and High 3' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Direct only 2' }))
    expect(rowsShown().every((r) => r.includes('lodash@4.17.20'))).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Has a fix 4' }))
    expect(rowsShown().some((r) => r.includes('flatmap-stream'))).toBe(false)

    await user.click(screen.getByRole('button', { name: 'All 5' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search package or advisory' }), 'hrpp')
    expect(rowsShown()).toHaveLength(1)
    expect(rowsShown()[0]).toContain('qs@6.7.0')

    await user.clear(screen.getByRole('searchbox', { name: 'Search package or advisory' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search package or advisory' }), 'no-such-package')
    expect(screen.getByText('No findings match.')).toBeInTheDocument()
  })

  it('warns when the scan is partial, before the tiles, and says what was left out', async () => {
    const { scanId } = serverWith('PARTIAL', { unchecked: 12, skipped: 2 })
    await openResults(scanId)

    const banner = screen.getByRole('note', { name: 'Partial scan' })
    expect(banner).toHaveTextContent("12 packages couldn't be checked")
    expect(banner).toHaveTextContent('2 lockfile entries were skipped')
    expect(banner).toHaveTextContent('not shown as clean')
    expect(screen.getByText('5 findings in 4 packages. 126 packages have no known advisory.')).toBeInTheDocument()
  })

  it('says clearly when a completed scan found nothing, and only then shows the status in green', async () => {
    const { scanId } = serverWith('COMPLETED', { findings: [] })
    await openResults(scanId)

    expect(screen.getByText('No known advisories for these 142 packages.')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toHaveClass('text-ok')
    expect(screen.queryByRole('table', { name: 'Findings' })).not.toBeInTheDocument()
  })

  it('follows a running scan and shows the results once it finishes, then stops asking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { server, scanId, finish } = serverWith('RUNNING')
      renderAt(`/scans/${scanId}`, { advanceTimers: vi.advanceTimersByTime })
      expect(await screen.findByRole('heading', { name: 'Scanning shop-api', level: 1 })).toBeInTheDocument()
      expect(screen.getByText(/You can leave this page; the scan keeps running/)).toBeInTheDocument()

      finish('COMPLETED')
      await act(() => vi.advanceTimersByTimeAsync(2000))
      expect(await screen.findByRole('table', { name: 'Findings' })).toBeInTheDocument()

      const reads = readsOfScan(server).length
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(readsOfScan(server)).toHaveLength(reads)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows why a scan failed and how to try again', async () => {
    const { scanId } = serverWith('FAILED', { errorMessage: 'The scan stopped because of an unexpected error. Try again.' })
    const user = await openResults(scanId)

    expect(screen.getByText('The scan stopped because of an unexpected error. Try again.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Upload the lockfile again' }))
    expect(await screen.findByRole('region', { name: 'Start a scan' })).toBeInTheDocument()
  })

  it('shows "Scan not found" for an unknown or someone else\'s scan', async () => {
    fakeServer({ signedIn: true })
    renderAt('/scans/00000000-0000-4000-8000-000000000099')
    expect(await screen.findByRole('heading', { name: 'Scan not found' })).toBeInTheDocument()
  })

  it('is opened from the project page and from the scan history', async () => {
    const { server, projectId } = serverWith('COMPLETED')
    const user = renderAt(`/projects/${projectId}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(within(screen.getByRole('list', { name: 'Recent scans' })).getByRole('link', { name: '1 Dec 2026, 14:32' }))
    expect(await screen.findByRole('table', { name: 'Findings' })).toBeInTheDocument()

    await user.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'shop-api' }))
    await user.click(await within(await screen.findByRole('main')).findByRole('link', { name: 'Scan history' }))
    await user.click(within(await screen.findByRole('table', { name: 'Scans of shop-api' })).getByRole('link', { name: '1 Dec 2026, 14:32' }))
    expect(await screen.findByRole('table', { name: 'Findings' })).toBeInTheDocument()
    expect(server.requests).toContain(`GET /api/scans/${server.scanIds(projectId)[0]}/findings`)
  })
})
