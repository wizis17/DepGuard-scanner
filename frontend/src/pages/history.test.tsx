import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

type Server = ReturnType<typeof fakeServer>

/** Four scans of shop-api, as in wireframe 8 (newest first). */
const ROWS = [
  {
    id: 's4',
    status: 'COMPLETED',
    sourceFileName: 'package-lock.json',
    createdAt: '2026-12-01T14:32:00Z',
    completedAt: '2026-12-01T14:33:00Z',
    packageCount: 142,
    findingCount: 11,
    uncheckedCount: 0,
    previousScanId: 's3',
    sincePrevious: { new: 2, resolved: 1, notChecked: 0 },
  },
  {
    id: 's3',
    status: 'PARTIAL',
    sourceFileName: 'package-lock.json',
    createdAt: '2026-11-28T10:05:00Z',
    completedAt: '2026-11-28T10:06:00Z',
    packageCount: 139,
    findingCount: 10,
    uncheckedCount: 12,
    previousScanId: 's1',
    sincePrevious: { new: 0, resolved: 3, notChecked: 1 },
  },
  {
    id: 's2',
    status: 'FAILED',
    sourceFileName: 'package-lock.json',
    createdAt: '2026-11-25T16:40:00Z',
    completedAt: '2026-11-25T16:40:00Z',
    packageCount: 139,
    findingCount: 0,
    uncheckedCount: 0,
    previousScanId: null,
    sincePrevious: null,
  },
  {
    id: 's1',
    status: 'COMPLETED',
    sourceFileName: 'package-lock.json',
    createdAt: '2026-11-20T09:12:00Z',
    completedAt: '2026-11-20T09:13:00Z',
    packageCount: 137,
    findingCount: 13,
    uncheckedCount: 0,
    previousScanId: null,
    sincePrevious: null,
  },
]

const about = (id: string) => {
  const row = ROWS.find((r) => r.id === id)!
  return { id, status: row.status, sourceFileName: row.sourceFileName, createdAt: row.createdAt }
}

/** The comparison the backend would send for each pair. */
const COMPARISONS: Record<string, object> = {
  's4~s3': {
    scan: about('s4'),
    base: about('s3'),
    new: [
      {
        packageName: 'path-to-regexp',
        osvId: 'GHSA-9wv6-86v2-598j',
        severity: 'HIGH',
        summary: 'path-to-regexp outputs backtracking regular expressions',
        versions: ['0.1.7'],
        otherVersions: ['0.1.7'],
        reason: 'same-version',
      },
      {
        packageName: 'cookie',
        osvId: 'GHSA-pxg6-pf52-xh8x',
        severity: 'LOW',
        summary: null,
        versions: ['0.4.0'],
        otherVersions: [],
        reason: 'added',
      },
    ],
    resolved: [
      {
        packageName: 'minimatch',
        osvId: 'GHSA-f8q6-p94x-37v3',
        severity: 'HIGH',
        summary: 'minimatch ReDoS vulnerability',
        versions: ['3.0.4'],
        otherVersions: ['3.1.2'],
        reason: 'version-changed',
      },
    ],
    notChecked: [],
    unchanged: 9,
  },
  's3~s1': {
    scan: about('s3'),
    base: about('s1'),
    new: [],
    resolved: [
      {
        packageName: 'request',
        osvId: 'GHSA-p8p7-x288-28g6',
        severity: 'MEDIUM',
        summary: null,
        versions: ['2.88.2'],
        otherVersions: [],
        reason: 'removed',
      },
    ],
    notChecked: [
      {
        packageName: 'lodash',
        osvId: 'GHSA-35jh-r3h4-6jhm',
        severity: 'HIGH',
        summary: null,
        versions: ['4.17.20'],
        otherVersions: ['4.17.20'],
        reason: 'not-checked-now',
      },
    ],
    unchanged: 10,
  },
}

function serverWithHistory() {
  const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
  server.override('GET /api/projects/:id/history', () => server.json(200, { scans: ROWS }))
  server.override('GET /api/scans/:id/compare', (_body, params) => {
    const comparison = COMPARISONS[`${params.id}~${params.with}`]
    return comparison ? server.json(200, comparison) : server.json(404, { error: 'Not found' })
  })
  return server
}

async function openHistory(server: Server) {
  const projectId = server.projectIds()[0]!
  const user = renderAt(`/projects/${projectId}/history`)
  await screen.findByRole('heading', { name: 'Scan history', level: 1 })
  return { user, projectId }
}

const table = () => screen.getByRole('table', { name: 'Scans of shop-api' })
const rowFor = (date: string) => within(table()).getByText(date).closest('tr') as HTMLElement
const compareRequests = (server: Server) => server.requests.filter((r) => r.includes('/compare'))

describe('scan history (/projects/:projectId/history, tracker 11.2)', () => {
  it('lists every scan with its status, findings, changes since the previous one and packages', async () => {
    const server = serverWithHistory()
    await openHistory(server)

    expect(screen.getByText('4 scans of shop-api')).toBeInTheDocument()
    const newest = rowFor('1 Dec 2026, 14:32')
    expect(within(newest).getByText('Completed')).toBeInTheDocument()
    expect(within(newest).getByText('11')).toBeInTheDocument()
    expect(within(newest).getByText('+2 new')).toBeInTheDocument()
    expect(within(newest).getByText('−1 resolved')).toBeInTheDocument()
    expect(within(newest).getByText('142')).toBeInTheDocument()

    const partial = rowFor('28 Nov 2026, 10:05')
    expect(within(partial).getByText('12 packages not checked')).toBeInTheDocument()
    expect(within(partial).getByText('1 finding not rechecked')).toBeInTheDocument()

    expect(within(rowFor('25 Nov 2026, 16:40')).getByText('Failed')).toBeInTheDocument()
    expect(within(rowFor('20 Nov 2026, 09:12')).getByText('First scan')).toBeInTheDocument()
  })

  it('compares the newest scan with the one before it, with the reason for each change', async () => {
    const server = serverWithHistory()
    await openHistory(server)

    const comparison = await screen.findByRole('region', { name: '1 Dec 2026, 14:32 compared with 28 Nov 2026, 10:05' })
    expect(compareRequests(server)).toEqual(['GET /api/scans/s4/compare?with=s3'])

    const added = within(comparison).getByRole('list', { name: 'New findings' })
    const [first, second] = within(added).getAllByRole('listitem')
    expect(first).toHaveTextContent('High')
    expect(first).toHaveTextContent('path-to-regexp@0.1.7')
    expect(first).toHaveTextContent('GHSA-9wv6-86v2-598j')
    expect(first).toHaveTextContent('Same package version as before; the advisory data changed since the earlier scan.')
    expect(second).toHaveTextContent('New in the lockfile since the earlier scan.')

    const resolved = within(comparison).getByRole('list', { name: 'Resolved findings' })
    expect(resolved).toHaveTextContent('minimatch@3.0.4')
    expect(resolved).toHaveTextContent('Changed to 3.1.2.')
    // The earlier scan was partial, so "new" may include findings it missed.
    expect(within(comparison).getByText(/The earlier scan was partial/)).toBeInTheDocument()
  })

  it('compares another scan when its row is chosen, and keeps findings it could not recheck apart from resolved ones', async () => {
    const server = serverWithHistory()
    const { user } = await openHistory(server)
    await screen.findByRole('region', { name: /compared with/ })

    await user.click(within(rowFor('28 Nov 2026, 10:05')).getByRole('button', { name: 'Compare with the scan before' }))

    const comparison = await screen.findByRole('region', { name: '28 Nov 2026, 10:05 compared with 20 Nov 2026, 09:12' })
    expect(within(comparison).getByRole('list', { name: 'Resolved findings' })).toHaveTextContent('No longer in the lockfile.')
    const notChecked = within(comparison).getByRole('list', { name: 'Not checked in this scan' })
    expect(notChecked).toHaveTextContent('lodash@4.17.20')
    expect(notChecked).toHaveTextContent("Couldn't be checked in this scan, so it may still be there.")
    expect(within(comparison).getByText('None')).toBeInTheDocument() // no new findings
    expect(within(rowFor('28 Nov 2026, 10:05')).getByRole('button', { name: 'Compare with the scan before' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('offers no comparison for the first scan or a failed one', async () => {
    const server = serverWithHistory()
    await openHistory(server)

    expect(within(rowFor('20 Nov 2026, 09:12')).queryByRole('button')).not.toBeInTheDocument()
    expect(within(rowFor('25 Nov 2026, 16:40')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says when there is nothing to compare yet', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    await openHistory(server)

    expect(screen.getByText('No scans yet.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /compared with/ })).not.toBeInTheDocument()
  })

  it('says when the comparison cannot be loaded, and tries again', async () => {
    const server = serverWithHistory()
    server.override('GET /api/scans/:id/compare', () => 'network-error')
    const { user } = await openHistory(server)

    expect(await screen.findByText("Can't load this comparison.")).toBeInTheDocument()
    server.override('GET /api/scans/:id/compare', () => server.json(200, COMPARISONS['s4~s3']))
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('list', { name: 'New findings' })).toBeInTheDocument()
  })

  it('shows "Project not found" for an unknown or someone else\'s project', async () => {
    fakeServer({ signedIn: true })
    renderAt('/projects/00000000-0000-4000-8000-000000000099/history')
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
  })

  it('is reached from the project page, and "New scan" leads back to it', async () => {
    const server = serverWithHistory()
    const projectId = server.projectIds()[0]!
    const user = renderAt(`/projects/${projectId}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Scan history' }))
    await screen.findByRole('heading', { name: 'Scan history', level: 1 })
    await user.click(screen.getByRole('link', { name: 'New scan' }))

    expect(await screen.findByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
  })
})
