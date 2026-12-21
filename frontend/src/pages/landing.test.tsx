import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

// jsdom has no scrollIntoView; the page calls it for "#how-it-works".
const scrollIntoView = vi.fn()
afterEach(() => {
  scrollIntoView.mockClear()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})
const stubScroll = () => {
  Element.prototype.scrollIntoView = scrollIntoView
}

const hero = () => screen.findByRole('heading', { name: 'Know what’s vulnerable in your npm tree', level: 1 })

describe('landing page (/, tracker 12.3, wireframe 1)', () => {
  it('explains DepGuard to a visitor and leads to sign-up or the sample report', async () => {
    const server = fakeServer()
    renderAt('/')
    await hero()

    expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/sign-up')
    expect(screen.getByRole('link', { name: 'See a sample report' })).toHaveAttribute('href', '/sample')
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in')
    expect(within(header).getByRole('link', { name: 'Sample report' })).toHaveAttribute('href', '/sample')

    const steps = screen.getByRole('region', { name: 'How it works' })
    // Its three steps are centred, so the heading is centred with them.
    expect(within(steps).getByRole('heading', { name: 'How it works', level: 2 })).toHaveClass('text-center')
    expect(within(steps).getAllByRole('listitem').map((li) => within(li).getByRole('heading').textContent)).toEqual([
      'Upload lockfile',
      'Match against OSV',
      'Fix what matters first',
    ])
    // Only the session check; the page itself needs no API.
    expect(server.requests.every((r) => r === 'GET /api/auth/me')).toBe(true)
  })

  it('shows a real scan in "What a scan looks like": the sample report\'s counts and its most severe findings', async () => {
    fakeServer()
    renderAt('/')
    await hero()

    const example = screen.getByRole('region', { name: 'What a scan looks like' })
    expect(within(within(example).getByRole('group', { name: 'Critical' })).getByText('1')).toBeInTheDocument()
    expect(within(within(example).getByRole('group', { name: 'High' })).getByText('9')).toBeInTheDocument()
    expect(within(within(example).getByRole('group', { name: 'Packages scanned' })).getByText('54')).toBeInTheDocument()
    const rows = within(within(example).getByRole('table', { name: 'Findings' })).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('minimist@1.2.5')
    expect(rows[0]).toHaveTextContent('GHSA-xvch-5gv4-984h')
    expect(within(example).getByRole('link', { name: 'See the full sample report' })).toHaveAttribute('href', '/sample')
    // Each example row opens that finding in the sample report.
    expect(within(rows[0]!).getByRole('link', { name: 'minimist@1.2.5' })).toHaveAttribute('href', '/sample?finding=sample-1')
  })

  it('keeps the first screen to text: headline, one paragraph and both buttons in the middle, no lockfile card', async () => {
    fakeServer()
    renderAt('/')
    const first = (await hero()).closest('section')!

    // The lockfile excerpt and its floating figures are gone; the sample below still shows real findings.
    expect(screen.queryByRole('figure', { name: 'package-lock.json' })).not.toBeInTheDocument()
    expect(screen.queryByText(/packages scanned$/)).not.toBeInTheDocument()
    expect(screen.queryByText(/fixed in 1\.2\.6/)).not.toBeInTheDocument()

    expect(within(first).getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/sign-up')
    expect(within(first).getByRole('link', { name: 'See a sample report' })).toHaveAttribute('href', '/sample')
    expect(first).toHaveClass('text-center')
  })

  it('says plainly what DepGuard does and does not do', async () => {
    fakeServer()
    renderAt('/')
    await hero()

    expect(screen.getByRole('heading', { name: 'Files are parsed, never executed' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Detects known advisories only' })).toBeInTheDocument()
    expect(screen.getByText(/A clean scan means no known issue, not that the code is safe/)).toBeInTheDocument()
    expect(within(screen.getByRole('contentinfo')).getByText(/Advisory data from OSV\.dev/)).toHaveTextContent('DepGuard Scanner · Advisory data from OSV.dev')
    // The two notes are ordinary cards: they follow the theme instead of flipping to white in dark mode and black in light.
    expect(screen.getByRole('region', { name: 'What DepGuard does and does not do' }).querySelector('.bg-action')).toBeNull()
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: /wizis17\/DepGuard-scanner/ })).toHaveAttribute(
      'href',
      'https://github.com/wizis17/DepGuard-scanner',
    )
  })

  it('sends a signed-in user straight to their projects: the landing page is for newcomers', async () => {
    fakeServer({ signedIn: true })
    renderAt('/')

    expect(await screen.findByRole('heading', { name: 'Create your first project' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Know what’s vulnerable in your npm tree' })).not.toBeInTheDocument()
  })

  it('shows nothing of the landing page while it is still checking who is signed in, so a signed-in user never sees it flash', async () => {
    const server = fakeServer({ signedIn: true })
    let answer = () => {}
    server.override('GET /api/auth/me', () => new Promise((resolve) => (answer = () => resolve(server.json(200, { user: server.session })))))
    renderAt('/')

    expect(await screen.findByRole('status')).toHaveTextContent('Loading')
    expect(screen.queryByRole('heading', { name: 'Know what’s vulnerable in your npm tree' })).not.toBeInTheDocument()
    answer()
    expect(await screen.findByRole('heading', { name: 'Create your first project' })).toBeInTheDocument()
  })

  it('scrolls to "How it works" when the address ends in #how-it-works', async () => {
    stubScroll()
    fakeServer()
    renderAt('/#how-it-works')
    await hero()

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('how-it-works'))
  })

  it('scrolls again when the header link is used a second time, after the visitor scrolled away', async () => {
    stubScroll()
    fakeServer()
    const user = renderAt('/#how-it-works')
    await hero()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)

    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'How it works' }))

    expect(scrollIntoView).toHaveBeenCalledTimes(2)
  })

  it('does not scroll anywhere when the address has no hash', async () => {
    stubScroll()
    fakeServer()
    renderAt('/')
    await hero()

    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('takes a visitor from another public page to "How it works" with the header link', async () => {
    stubScroll()
    fakeServer()
    const user = renderAt('/sample')
    await screen.findByRole('heading', { name: 'shop-api' })

    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'How it works' }))
    await hero()

    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('how-it-works'))
  })

  it('shows each step and feature with an icon, all of them hidden from screen readers', async () => {
    fakeServer()
    renderAt('/')
    await hero()
    const main = screen.getByRole('main')

    // Every icon and the floating figures are decoration: screen readers get the text only.
    const icons = [...main.querySelectorAll('svg')]
    expect(icons.length).toBeGreaterThanOrEqual(10) // 3 steps, 5 features, 2 notes
    expect(icons.filter((svg) => !svg.closest('[aria-hidden="true"]'))).toEqual([])

    const steps = within(screen.getByRole('list', { name: 'How it works' })).getAllByRole('listitem')
    expect(steps.map((step) => step.querySelector('svg') !== null)).toEqual([true, true, true])

    const features = within(screen.getByRole('heading', { name: 'What you get' }).closest('section')!).getAllByRole('listitem')
    expect(features.map((feature) => feature.querySelector('svg') !== null)).toEqual([true, true, true, true, true])
  })

  it('lists report export now that it is built (tracker 13.2, D45: only built features)', async () => {
    fakeServer()
    renderAt('/')
    await hero()

    const features = within(screen.getByRole('heading', { name: 'What you get' }).closest('section')!)
    expect(features.getByRole('heading', { name: 'CSV and PDF export' })).toBeInTheDocument()
    expect(features.getByText('Download a scan as a PDF to share or attach to a review, or as a CSV for spreadsheets.')).toBeInTheDocument()
  })
})
