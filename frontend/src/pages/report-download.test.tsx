import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

type Status = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED'
type User = ReturnType<typeof renderAt>

/** shop-api with one scan in the given state; the fake backend answers the report like the real one. */
function serverWith(status: Status) {
  const server = fakeServer({
    signedIn: true,
    projects: [{ name: 'shop-api', scans: [{ status, sourceFileName: 'package-lock.json', createdAt: '2026-12-01T14:32:00Z', completedAt: null }] }],
  })
  const scanId = server.scanIds(server.projectIds()[0]!)[0]!
  return { server, scanId }
}

async function openScan(scanId: string, heading: string | RegExp = 'shop-api') {
  const user = renderAt(`/scans/${scanId}`)
  await screen.findByRole('heading', { name: heading, level: 1 })
  return user
}

const exportButton = () => screen.getByRole('button', { name: 'Export report' })
const PDF = 'PDF report'
const CSV = 'CSV (spreadsheet)'
/** Opens the Export menu and picks a format. */
async function choose(user: User, format: typeof PDF | typeof CSV) {
  await user.click(exportButton())
  await user.click(screen.getByRole('button', { name: format }))
}

/** What the page saved: the temporary link's file name and address, and the addresses it let go. */
const saved: { download: string; href: string }[] = []
const revoked: string[] = []

beforeEach(() => {
  saved.length = 0
  revoked.length = 0
  // jsdom has no object URLs and doesn't download; record what the page asks for instead.
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:report-1') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn((url: string) => revoked.push(url)) })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ download: this.download, href: this.getAttribute('href') ?? '' })
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('report export menu (tracker 13.2)', () => {
  it.each(['COMPLETED', 'PARTIAL'] as const)('offers one Export button for a %s scan, an icon named for screen readers and in a tooltip', async (status) => {
    const { scanId } = serverWith(status)
    await openScan(scanId)

    const button = exportButton()
    expect(button).toBeEnabled()
    expect(button.textContent).toBe('')
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(button).toHaveAttribute('title', 'Export report')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: PDF })).not.toBeInTheDocument()
  })

  it('opens a menu that names both formats in words', async () => {
    const { scanId } = serverWith('COMPLETED')
    const user = await openScan(scanId)

    await user.click(exportButton())

    expect(exportButton()).toHaveAttribute('aria-expanded', 'true')
    const menu = document.getElementById(exportButton().getAttribute('aria-controls')!)!
    expect(menu).toHaveTextContent(PDF)
    expect(menu).toHaveTextContent(CSV)
  })

  it(`opens from the button's left edge, so on a phone it stays on screen (the button is left of "New scan")`, async () => {
    const { scanId } = serverWith('COMPLETED')
    const user = await openScan(scanId)

    await user.click(exportButton())

    const panel = document.getElementById(exportButton().getAttribute('aria-controls')!)!
    expect(panel).toHaveClass('left-0')
    expect(panel).not.toHaveClass('right-0')
  })

  it('gives keyboard focus back to the Export button after a format is chosen', async () => {
    const { scanId } = serverWith('COMPLETED')
    const user = await openScan(scanId)

    await user.click(exportButton())
    await user.keyboard('{Tab}{Enter}') // to "PDF report", then choose it

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(exportButton()).toHaveFocus()
  })

  it('closes on Escape, giving focus back to the button, and on a click outside', async () => {
    const { scanId } = serverWith('COMPLETED')
    const user = await openScan(scanId)

    await user.click(exportButton())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: PDF })).not.toBeInTheDocument()
    expect(exportButton()).toHaveFocus()

    await user.click(exportButton())
    await user.click(screen.getByRole('heading', { name: 'shop-api', level: 1 }))
    expect(screen.queryByRole('button', { name: PDF })).not.toBeInTheDocument()
  })

  it('offers no export for a failed scan', async () => {
    const { scanId } = serverWith('FAILED')
    await openScan(scanId)

    expect(screen.queryByRole('button', { name: 'Export report' })).not.toBeInTheDocument()
  })

  it('offers no export while the scan runs', async () => {
    const { scanId } = serverWith('RUNNING')
    await openScan(scanId, 'Scanning shop-api')

    expect(screen.queryByRole('button', { name: 'Export report' })).not.toBeInTheDocument()
  })

  it("saves the PDF under the server's file name and closes the menu", async () => {
    const { server, scanId } = serverWith('COMPLETED')
    const user = await openScan(scanId)

    await choose(user, PDF)

    await waitFor(() => expect(saved).toEqual([{ download: 'depguard-shop-api-2026-12-01.pdf', href: 'blob:report-1' }]))
    expect(server.requests).toContain(`GET /api/scans/${scanId}/report?format=pdf`)
    await waitFor(() => expect(revoked).toEqual(['blob:report-1']))
    expect(screen.queryByRole('button', { name: PDF })).not.toBeInTheDocument()
  })

  it('saves the CSV', async () => {
    const { server, scanId } = serverWith('PARTIAL')
    const user = await openScan(scanId)

    await choose(user, CSV)

    await waitFor(() => expect(saved).toEqual([{ download: 'depguard-shop-api-2026-12-01.csv', href: 'blob:report-1' }]))
    expect(server.requests).toContain(`GET /api/scans/${scanId}/report?format=csv`)
  })

  it('says "Preparing…" while it waits, and asks only once', async () => {
    const { server, scanId } = serverWith('COMPLETED')
    let answer!: () => void
    server.override(
      'GET /api/scans/:id/report',
      () =>
        new Promise((resolve) => {
          answer = () => resolve(new Response(new Blob(['%PDF-']), { headers: { 'Content-Disposition': 'attachment; filename="r.pdf"' } }))
        }),
    )
    const user = await openScan(scanId)

    await choose(user, PDF)
    const preparing = await screen.findByRole('button', { name: 'Preparing…' })
    // Not disabled, so it keeps keyboard focus; it ignores presses while busy.
    expect(preparing).toHaveAttribute('aria-disabled', 'true')
    expect(preparing).toHaveFocus()
    expect(preparing).toHaveAttribute('title', 'Preparing…')
    expect(screen.getByRole('status')).toHaveTextContent('Preparing the PDF report…')
    await user.click(preparing)
    answer()

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(server.requests.filter((r) => r.includes('/report?'))).toHaveLength(1)
    expect(exportButton()).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it.each([
    [409, 'The report is available once the scan has finished.'],
    [404, 'This scan no longer exists.'],
    [500, "Can't download the report. Check your connection and try again."],
    [429, 'Too many reports in a short time. Wait a minute and try again.'],
  ])('says what went wrong on a %i', async (status, message) => {
    const { server, scanId } = serverWith('COMPLETED')
    server.override('GET /api/scans/:id/report', () => server.json(status, { error: 'x' }))
    const user = await openScan(scanId)

    await choose(user, CSV)

    expect(await screen.findByText("Couldn't download the report.")).toBeInTheDocument()
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(saved).toEqual([])
  })

  it('sends you to sign in if the session expired', async () => {
    const { server, scanId } = serverWith('COMPLETED')
    server.override('GET /api/scans/:id/report', () => server.json(401, { error: 'Sign in required' }))
    const user = await openScan(scanId)

    await choose(user, PDF)

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
