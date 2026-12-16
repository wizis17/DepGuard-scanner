import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const hero = () => screen.findByRole('heading', { name: 'Find known vulnerabilities in your npm dependencies', level: 1 })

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

  it('marks the vulnerable lines in the lockfile excerpt with the advisory that matches them', async () => {
    fakeServer()
    renderAt('/')
    await hero()

    const excerpt = screen.getByRole('figure', { name: 'package-lock.json' })
    expect(excerpt).toHaveTextContent('"node_modules/lodash"')
    expect(excerpt).toHaveTextContent('"version": "4.17.20"')
    expect(excerpt).toHaveTextContent('GHSA-35jh-r3h4-6jhm')
    expect(excerpt).toHaveTextContent('Fixed in 4.17.21')
    expect(excerpt).toHaveTextContent('GHSA-hrpp-h998-j3pp')
    expect(excerpt).toHaveTextContent('via express')
  })

  it('says plainly what DepGuard does and does not do', async () => {
    fakeServer()
    renderAt('/')
    await hero()

    expect(screen.getByRole('heading', { name: 'Files are parsed, never executed' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Detects known advisories only' })).toBeInTheDocument()
    expect(screen.getByText(/A clean scan means no known issue, not that the code is safe/)).toBeInTheDocument()
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: /wizis17\/DepGuard-scanner/ })).toHaveAttribute(
      'href',
      'https://github.com/wizis17/DepGuard-scanner',
    )
  })

  it('sends a signed-in user straight to their projects: the landing page is for newcomers', async () => {
    fakeServer({ signedIn: true })
    renderAt('/')

    expect(await screen.findByRole('heading', { name: 'Create your first project' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Find known vulnerabilities in your npm dependencies' })).not.toBeInTheDocument()
  })

  it('shows nothing of the landing page while it is still checking who is signed in, so a signed-in user never sees it flash', async () => {
    const server = fakeServer({ signedIn: true })
    let answer = () => {}
    server.override('GET /api/auth/me', () => new Promise((resolve) => (answer = () => resolve(server.json(200, { user: server.session })))))
    renderAt('/')

    expect(await screen.findByRole('status')).toHaveTextContent('Loading')
    expect(screen.queryByRole('heading', { name: 'Find known vulnerabilities in your npm dependencies' })).not.toBeInTheDocument()
    answer()
    expect(await screen.findByRole('heading', { name: 'Create your first project' })).toBeInTheDocument()
  })
})
