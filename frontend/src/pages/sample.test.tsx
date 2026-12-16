import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const openSample = async (path = '/sample') => {
  const server = fakeServer()
  const user = renderAt(path)
  await screen.findByRole('heading', { name: 'shop-api', level: 1 })
  return { server, user }
}
const rows = () => within(screen.getByRole('table', { name: 'Findings' })).getAllByRole('row').slice(1)

describe('public sample report (/sample, tracker 12.3)', () => {
  it('shows a real scan without an account, and says what it is', async () => {
    const { server } = await openSample()

    const note = screen.getByRole('note', { name: 'Sample report' })
    // A demo project made for the sample: nobody's real project; only the advisory data is real.
    expect(note).toHaveTextContent('demo project')
    expect(note).toHaveTextContent('real advisory data from OSV')
    expect(note).toHaveTextContent('16 Dec 2026')
    expect(within(note).getByRole('link', { name: 'Scan your own lockfile' })).toHaveAttribute('href', '/sign-up')

    expect(within(screen.getByRole('group', { name: 'Critical' })).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Packages scanned' })).getByText('4 direct, 50 transitive')).toBeInTheDocument()
    expect(rows()).toHaveLength(23)
    expect(rows()[0]).toHaveTextContent('mkdirp › minimist')
    expect(screen.getByText('23 findings in 10 packages. 44 packages have no known advisory.')).toBeInTheDocument()
    // Nothing about scans is asked from the API: the data is part of the page.
    expect(server.requests.filter((r) => r.includes('/api/scans') || r.includes('/api/findings'))).toEqual([])
  })

  it('filters like the real results page', async () => {
    const { user } = await openSample()

    await user.click(screen.getByRole('button', { name: 'Critical and High 10' }))
    expect(rows()).toHaveLength(10)
    await user.click(screen.getByRole('button', { name: 'Direct only 8' }))
    expect(rows().every((row) => /lodash|semver|express/.test(row.textContent ?? ''))).toBe(true)
  })

  it('opens a finding from the sample data, with the path it comes in by', async () => {
    const { server, user } = await openSample()

    await user.click(within(rows()[0]!).getByRole('link', { name: 'minimist@1.2.5' }))

    const panel = await screen.findByRole('dialog')
    await waitFor(() => expect(within(panel).queryByText('Loading finding…')).not.toBeInTheDocument())
    expect(within(panel).getByRole('heading', { name: 'Prototype Pollution in minimist' })).toBeInTheDocument()
    expect(within(within(panel).getByRole('list', { name: 'Paths' })).getAllByRole('listitem')[0]).toHaveTextContent(
      'shop-api › mkdirp@0.5.5 › minimist@1.2.5',
    )
    expect(server.requests.filter((r) => r.includes('/api/findings'))).toEqual([])
  })

  it('opens a linked finding straight away', async () => {
    await openSample('/sample?finding=sample-2')
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('lodash@4.17.20'))
  })

  it('says so for a linked finding that is not in the sample', async () => {
    await openSample('/sample?finding=not-a-sample')
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('This finding was not found'))
  })

  it('treats a link naming a built-in object property (constructor) as not found', async () => {
    await openSample('/sample?finding=constructor')
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('This finding was not found'))
  })

  it('sends a signed-in user from the sample to their projects', async () => {
    fakeServer({ signedIn: true })
    renderAt('/sample')
    const note = await screen.findByRole('note', { name: 'Sample report' })
    await waitFor(() => expect(within(note).getByRole('link', { name: 'Scan your own lockfile' })).toHaveAttribute('href', '/projects'))
  })
})
