import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FAKE_COMMIT, fakeServer, type FakeGitHub } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const REPOS = [
  { fullName: 'alice/shop', defaultBranch: 'main', pushedAt: '2026-12-19T10:00:00Z', description: 'A shop' },
  { fullName: 'alice/blog', defaultBranch: 'trunk', pushedAt: null, description: null },
]

/** Opens the project page; `github` sets up the fake GitHub side. */
async function openProject(github: FakeGitHub = {}, query = '') {
  const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }], github })
  const projectId = server.projectIds()[0]!
  const user = renderAt(`/projects/${projectId}${query}`)
  await screen.findByRole('heading', { name: 'shop-api', level: 1 })
  return { server, projectId, user }
}

const githubTab = () => screen.getByRole('tab', { name: 'From GitHub' })
const linkField = () => screen.getByLabelText('Repository link')

describe('scan a GitHub repository on the project page (tracker 13.4, D49)', () => {
  it('offers "Upload files" first and "From GitHub" beside it', async () => {
    await openProject()

    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Upload files', 'From GitHub'])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Start scan' })).toBeInTheDocument()
  })

  it('switches tabs with the arrow keys', async () => {
    const { user } = await openProject()

    screen.getByRole('tab', { name: 'Upload files' }).focus()
    await user.keyboard('{ArrowRight}')

    expect(githubTab()).toHaveAttribute('aria-selected', 'true')
    expect(githubTab()).toHaveFocus()
    expect(linkField()).toBeInTheDocument()
  })

  it('finds the lockfiles of a pasted link, lets the person pick one, and queues the scan', async () => {
    const { user, server, projectId } = await openProject({ lockfiles: ['package-lock.json', 'packages/web/package-lock.json'] })

    await user.click(githubTab())
    await user.type(linkField(), 'https://github.com/octo/shop')
    await user.click(screen.getByRole('button', { name: 'Find lockfiles' }))

    const root = await screen.findByRole('radio', { name: 'package-lock.json' })
    expect(root).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'packages/web/package-lock.json' }))
    await user.click(screen.getByRole('button', { name: 'Scan' }))

    await waitFor(() => expect(screen.getByText('Scan queued. It is listed under Recent scans.')).toBeInTheDocument())
    expect(server.scanFileNames(projectId)).toEqual(['packages/web/package-lock.json'])
    const recent = screen.getByRole('list', { name: 'Recent scans' })
    expect(within(recent).getByText(/octo\/shop · main ·/)).toBeInTheDocument()
  })

  it('names the only lockfile on the button instead of asking', async () => {
    const { user } = await openProject()

    await user.click(githubTab())
    await user.type(linkField(), 'octo/shop')
    await user.click(screen.getByRole('button', { name: 'Find lockfiles' }))

    expect(await screen.findByRole('button', { name: 'Scan package-lock.json' })).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it("shows the server's message under the link field", async () => {
    const { user } = await openProject()

    await user.click(githubTab())
    await user.type(linkField(), 'not a link')
    await user.click(screen.getByRole('button', { name: 'Find lockfiles' }))

    expect(await screen.findByText('Paste a GitHub repository link, like https://github.com/owner/repo.')).toBeInTheDocument()
    expect(linkField()).toHaveAttribute('aria-invalid', 'true')
  })

  it("shows GitHub's limit as a message for the form", async () => {
    const { user, server } = await openProject()
    server.override('POST /api/projects/:id/github/lockfiles', () =>
      server.json(429, { error: "GitHub's request limit is used up until 13:05 UTC. Connect GitHub to get your own limit." }),
    )

    await user.click(githubTab())
    await user.type(linkField(), 'octo/shop')
    await user.click(screen.getByRole('button', { name: 'Find lockfiles' }))

    expect(await screen.findByText("GitHub's request limit is used up until 13:05 UTC. Connect GitHub to get your own limit.")).toBeInTheDocument()
  })

  it('offers "Connect GitHub" when the server has it and the account is not connected', async () => {
    const { user, projectId } = await openProject({ connect: true })

    await user.click(githubTab())

    const link = await within(screen.getByRole('main')).findByRole('link', { name: 'Connect GitHub' })
    expect(link).toHaveAttribute('href', `/api/github/connect?projectId=${projectId}`)
  })

  it('offers no connect link when the server has no connect set up', async () => {
    const { user } = await openProject()

    await user.click(githubTab())
    await screen.findByLabelText('Repository link')

    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Connect GitHub' })).not.toBeInTheDocument()
  })

  it("lists a connected account's repos; a filter narrows them and a click fills the link", async () => {
    const { user } = await openProject({ connect: true, connectedAs: 'alice', repos: REPOS })

    await user.click(githubTab())
    expect(await screen.findByText('Connected as @alice')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Your repos' })
    expect(within(list).getAllByRole('button')).toHaveLength(2)

    await user.type(screen.getByLabelText('Filter your repos'), 'blog')
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    await user.click(within(list).getByRole('button', { name: /alice\/blog/ }))

    expect(linkField()).toHaveValue('alice/blog')
    expect(screen.getByLabelText('Branch (optional)')).toHaveValue('trunk')
  })

  it('disconnects', async () => {
    const { user } = await openProject({ connect: true, connectedAs: 'alice', repos: REPOS })

    await user.click(githubTab())
    await user.click(await screen.findByRole('button', { name: 'Disconnect' }))

    expect(await within(screen.getByRole('main')).findByRole('link', { name: 'Connect GitHub' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Your repos' })).not.toBeInTheDocument()
    // The sidebar's GitHub line follows (tracker 13.6).
    expect(await within(document.getElementById('sidebar')!).findByRole('link', { name: 'Connect GitHub' })).toBeInTheDocument()
  })

  it('says GitHub is connected after coming back from GitHub and opens the GitHub tab', async () => {
    await openProject({ connect: true, connectedAs: 'alice', repos: REPOS }, '?github=connected')

    expect(await screen.findByText('GitHub connected.')).toBeInTheDocument()
    expect(githubTab()).toHaveAttribute('aria-selected', 'true')
  })

  it.each([
    ['cancelled', 'Connecting GitHub was cancelled.'],
    ['failed', "Connecting GitHub didn't work. Try again."],
    ['anything', "Connecting GitHub didn't work. Try again."],
  ])('explains ?github=%s', async (reason, text) => {
    await openProject({ connect: true }, `?github=${reason}`)
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})

describe('where a scan came from (tracker 13.4, D49)', () => {
  const githubScan = {
    status: 'COMPLETED' as const,
    sourceFileName: 'packages/web/package-lock.json',
    createdAt: '2026-12-20T10:00:00Z',
    completedAt: '2026-12-20T10:01:00Z',
    source: { repo: 'octo/shop', ref: 'main', commit: FAKE_COMMIT },
  }

  it('shows repo, branch, short commit (linked) and lockfile in Recent scans', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api', scans: [githubScan] }] })
    renderAt(`/projects/${server.projectIds()[0]!}`)

    const recent = await screen.findByRole('list', { name: 'Recent scans' })
    expect(within(recent).getByText(/octo\/shop · main ·/)).toHaveTextContent('octo/shop · main · abc1234 · packages/web/package-lock.json')
    expect(within(recent).getByRole('link', { name: 'abc1234' })).toHaveAttribute('href', `https://github.com/octo/shop/commit/${FAKE_COMMIT}`)
  })

  it('shows only the file name for an upload', async () => {
    const server = fakeServer({
      signedIn: true,
      projects: [{ name: 'shop-api', scans: [{ ...githubScan, source: null, sourceFileName: 'package-lock.json' }] }],
    })
    renderAt(`/projects/${server.projectIds()[0]!}`)

    const recent = await screen.findByRole('list', { name: 'Recent scans' })
    expect(within(recent).getByText('package-lock.json')).toBeInTheDocument()
    expect(within(recent).queryByRole('link', { name: /^[0-9a-f]{7}$/ })).not.toBeInTheDocument()
  })

  it('shows the same line on the scan page', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api', scans: [githubScan] }] })
    const scanId = server.scanIds(server.projectIds()[0]!)[0]!
    renderAt(`/scans/${scanId}`)

    expect(await screen.findByText(/octo\/shop · main ·/)).toHaveTextContent('octo/shop · main · abc1234 · packages/web/package-lock.json')
  })
})
