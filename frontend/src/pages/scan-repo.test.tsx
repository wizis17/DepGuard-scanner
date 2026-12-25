import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FAKE_COMMIT, fakeServer, type FakeGitHub } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const OLD_COMMIT = 'f'.repeat(40)
const REPOS = [
  { fullName: 'alice/shop', defaultBranch: 'main', pushedAt: '2026-12-19T10:00:00Z', description: null },
  { fullName: 'alice/blog', defaultBranch: 'trunk', pushedAt: null, description: null },
]

/** A project whose newest scan was read from octo/shop (tracker 13.5: it is linked to that repo). */
const linkedProject = (name: string, repo = 'octo/shop', path = 'package-lock.json') => ({
  name,
  scans: [
    {
      status: 'COMPLETED' as const,
      sourceFileName: path,
      createdAt: '2026-12-01T14:32:00Z',
      completedAt: '2026-12-01T14:33:00Z',
      source: { repo, ref: 'main', commit: OLD_COMMIT },
    },
  ],
})

type Seed = Parameters<typeof fakeServer>[0]

async function openProjects(seed: Seed = {}, path = '/projects') {
  const server = fakeServer({ signedIn: true, projects: [{ name: 'jj' }], ...seed })
  const user = renderAt(path)
  await screen.findByRole('heading', { name: 'Projects', level: 1 })
  return { server, user }
}

async function openDialog(seed: Seed = {}) {
  const opened = await openProjects(seed)
  await opened.user.click(pageButton())
  const dialog = await screen.findByRole('dialog', { name: 'Scan a repo' })
  return { ...opened, dialog }
}

/** The page's own button; the sidebar has one too (tracker 13.6). */
const pageButton = () => within(screen.getByRole('main')).getByRole('button', { name: 'Scan a repo' })
const linkField = () => screen.getByLabelText('Repository link')
const scanLink = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Scan link' })
const github = (settings: FakeGitHub) => ({ github: settings })

describe('"Scan a repo" on the Projects page (tracker 13.5)', () => {
  it('opens a dialog from the Projects page and closes it with Escape, back on the button', async () => {
    const { user } = await openDialog()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(pageButton()).toHaveFocus()
  })

  it('scans a pasted public link into a new project named after the repo, then opens the scan', async () => {
    const { user, server, dialog } = await openDialog()

    await user.type(linkField(), 'https://github.com/octo/shop')
    await user.click(scanLink(dialog))

    expect(await screen.findByRole('heading', { name: 'Scanning shop', level: 1 })).toBeInTheDocument()
    const id = server.projectIds().find((pid) => server.projectName(pid) === 'shop')!
    expect(server.scanSources(id)).toEqual([{ repo: 'octo/shop', ref: 'main', commit: FAKE_COMMIT }])
  })

  it('uses the project already linked to that repo and lockfile instead of making another', async () => {
    const { user, server, dialog } = await openDialog({ projects: [linkedProject('my-shop')] })

    await user.type(linkField(), 'octo/shop')
    await user.click(scanLink(dialog))

    expect(await screen.findByRole('heading', { name: 'Scanning my-shop', level: 1 })).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['my-shop'])
  })

  it('asks which lockfile when the repo has several, and names the project after its folder', async () => {
    const { user, server, dialog } = await openDialog(github({ lockfiles: ['package-lock.json', 'apps/web/package-lock.json'] }))

    await user.type(linkField(), 'octo/monorepo')
    await user.click(scanLink(dialog))

    const choice = await within(dialog).findByRole('group', { name: '2 lockfiles found. Which one?' })
    expect(within(choice).getByRole('radio', { name: 'package-lock.json' })).toBeChecked()
    await user.click(within(choice).getByRole('radio', { name: 'apps/web/package-lock.json' }))
    await user.click(within(choice).getByRole('button', { name: 'Scan' }))

    expect(await screen.findByRole('heading', { name: 'Scanning monorepo (apps/web)', level: 1 })).toBeInTheDocument()
    expect(server.projectNames()).toContain('monorepo (apps/web)')
  })

  it("shows the server's message under the link and makes no project for a link that isn't a repo", async () => {
    const { user, server, dialog } = await openDialog()

    await user.type(linkField(), 'not a link')
    await user.click(scanLink(dialog))

    expect(await within(dialog).findByText('Paste a GitHub repository link, like https://github.com/owner/repo.')).toBeInTheDocument()
    expect(linkField()).toHaveAttribute('aria-invalid', 'true')
    expect(server.projectNames()).toEqual(['jj'])
  })

  it("shows GitHub's limit message in the dialog", async () => {
    const { user, server, dialog } = await openDialog()
    server.override('POST /api/github/lockfiles', () => new Response(JSON.stringify({ error: 'Too many GitHub imports. Try again later.' }), { status: 429 }))

    await user.type(linkField(), 'octo/shop')
    await user.click(scanLink(dialog))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many GitHub imports. Try again later.')
  })

  it('lists a connected account\'s repos, says which already have a project, and scans one', async () => {
    const { user, server, dialog } = await openDialog({
      projects: [linkedProject('my-shop', 'alice/shop')],
      ...github({ connect: true, connectedAs: 'alice', repos: REPOS }),
    })

    expect(await within(dialog).findByText('Connected as @alice')).toBeInTheDocument()
    const rows = within(within(dialog).getByRole('list', { name: 'Your repos' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('alice/shop')
    expect(rows[0]).toHaveTextContent('project my-shop')
    expect(rows[1]).toHaveTextContent('new project')

    await user.click(within(dialog).getByRole('button', { name: 'Scan alice/blog' }))

    expect(await screen.findByRole('heading', { name: 'Scanning blog', level: 1 })).toBeInTheDocument()
    expect(server.projectNames()).toContain('blog')
  })

  it('filters the repo list', async () => {
    const { user, dialog } = await openDialog(github({ connect: true, connectedAs: 'alice', repos: REPOS }))

    await user.type(await within(dialog).findByLabelText('Filter your repos'), 'blo')

    const rows = within(within(dialog).getByRole('list', { name: 'Your repos' })).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('alice/blog')])
  })

  it('offers "Connect GitHub" when it is set up but not connected, and comes back to /projects', async () => {
    const { dialog } = await openDialog(github({ connect: true }))

    const link = await within(dialog).findByRole('link', { name: 'Connect GitHub' })
    expect(link).toHaveAttribute('href', '/api/github/connect')
    expect(within(dialog).getByLabelText('Repository link')).toBeInTheDocument()
  })

  it('leaves out connecting when the server has no GitHub app, and still takes a link', async () => {
    const { dialog } = await openDialog()

    await waitFor(() => expect(within(dialog).getByLabelText('Repository link')).toBeInTheDocument())
    expect(within(dialog).queryByRole('link', { name: 'Connect GitHub' })).not.toBeInTheDocument()
  })

  it('opens the dialog with a notice after coming back from GitHub', async () => {
    fakeServer({ signedIn: true, projects: [{ name: 'jj' }], github: { connect: true, connectedAs: 'alice', repos: REPOS } })
    renderAt('/projects?github=connected')

    const dialog = await screen.findByRole('dialog', { name: 'Scan a repo' })
    expect(within(dialog).getByRole('status')).toHaveTextContent('GitHub connected.')
  })

  it('stops saying "GitHub connected." after a disconnect', async () => {
    fakeServer({ signedIn: true, projects: [{ name: 'jj' }], github: { connect: true, connectedAs: 'alice', repos: REPOS } })
    const user = renderAt('/projects?github=connected')
    const dialog = await screen.findByRole('dialog', { name: 'Scan a repo' })
    expect(within(dialog).getByText('GitHub connected.')).toBeInTheDocument()

    await user.click(await within(dialog).findByRole('button', { name: 'Disconnect' }))

    expect(await within(dialog).findByRole('link', { name: 'Connect GitHub' })).toBeInTheDocument()
    expect(within(dialog).queryByText('GitHub connected.')).not.toBeInTheDocument()
  })

  it('offers to connect again when the connection turns out to have expired', async () => {
    const { server, user } = await openProjects(github({ connect: true, connectedAs: 'alice', repos: REPOS }))
    server.override('GET /api/github/repos', () => server.json(409, { error: 'Your GitHub connection has expired. Connect again.' }))

    await user.click(pageButton())
    const dialog = await screen.findByRole('dialog', { name: 'Scan a repo' })

    expect(await within(dialog).findByText('Your GitHub connection has expired. Connect again.')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Connect GitHub' })).toBeInTheDocument()
  })

  it('makes no project when too many scans were started this hour', async () => {
    const { user, server, dialog } = await openDialog()
    const text = "You've started too many scans in the last hour. Try again later."
    server.override('POST /api/github/lockfiles', () => server.json(429, { error: text }))

    await user.type(linkField(), 'octo/shop')
    await user.click(scanLink(dialog))

    expect(await within(dialog).findByText(text)).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['jj'])
  })

  it('offers it on the empty Projects page too', async () => {
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    await screen.findByRole('heading', { name: 'Create your first project' })

    await user.click(screen.getByRole('button', { name: 'Scan a GitHub repo' }))

    expect(await screen.findByRole('dialog', { name: 'Scan a repo' })).toBeInTheDocument()
  })
})

describe('"Scan now" on a project card (tracker 13.5)', () => {
  it('shows the repo on a linked card and scans the newest commit into the same project', async () => {
    const { user, server } = await openProjects({ projects: [{ name: 'jj' }, linkedProject('my-shop')] })
    const card = screen.getByRole('listitem', { name: 'my-shop' })
    expect(card).toHaveTextContent('octo/shop · main')
    expect(within(screen.getByRole('listitem', { name: 'jj' })).queryByRole('button', { name: /Scan now/ })).not.toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Scan now' }))

    expect(await screen.findByRole('heading', { name: 'Scanning my-shop', level: 1 })).toBeInTheDocument()
    const id = server.projectIds().find((pid) => server.projectName(pid) === 'my-shop')!
    expect(server.scanSources(id)[0]).toEqual({ repo: 'octo/shop', ref: 'main', commit: FAKE_COMMIT })
    expect(server.projectNames()).toEqual(['jj', 'my-shop'])
  })

  it('says so when the lockfile is no longer in the branch', async () => {
    const { user } = await openProjects({ projects: [linkedProject('web', 'octo/shop', 'apps/web/package-lock.json')] })
    const card = screen.getByRole('listitem', { name: 'web' })

    await user.click(within(card).getByRole('button', { name: 'Scan now' }))

    expect(await within(card).findByRole('alert')).toHaveTextContent('apps/web/package-lock.json is no longer in main.')
  })
})
