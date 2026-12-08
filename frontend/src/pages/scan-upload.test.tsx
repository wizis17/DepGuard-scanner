import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const MB = 1024 * 1024
const LOCKFILE = '{"name":"shop-api","lockfileVersion":3,"packages":{}}'

const jsonFile = (name: string, text = '{}') => new File([text], name, { type: 'application/json' })

/** A file that reports `bytes` as its size without allocating them. */
function fileOfSize(name: string, bytes: number) {
  const file = jsonFile(name)
  Object.defineProperty(file, 'size', { value: bytes })
  return file
}

const lockfileCard = () => screen.getByRole('group', { name: 'package-lock.json' })
const manifestCard = () => screen.getByRole('group', { name: 'package.json' })
const startButton = () => screen.getByRole('button', { name: 'Start scan' })

/** The status region is always on the page, so screen readers announce text put into it. */
const scanQueued = () => waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Scan queued.'))

/** Opens a project page with one project and returns the helpers. `applyAccept: false` lets a test pick any file. */
async function openProject() {
  const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
  const projectId = server.projectIds()[0]!
  const user = renderAt(`/projects/${projectId}`, { applyAccept: false })
  await screen.findByRole('heading', { name: 'shop-api', level: 1 })
  return { server, projectId, user }
}

describe('scan upload on the project page', () => {
  it('uploads a lockfile and lists the queued scan', async () => {
    const { server, projectId, user } = await openProject()

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    await user.click(startButton())

    await scanQueued()
    expect(within(screen.getByRole('list', { name: 'Recent scans' })).getByText('Queued')).toBeInTheDocument()
    expect(server.scanFileNames(projectId)).toEqual(['package-lock.json'])
    // Ready for the next upload.
    expect(within(lockfileCard()).getByLabelText('Choose package-lock.json')).toBeInTheDocument()
  })

  it('sends package.json too when one is chosen', async () => {
    const { server, user } = await openProject()
    let sent: string[] = []
    server.override('POST /api/projects/:id/scans', (body) => {
      sent = Object.keys(body)
      return server.json(202, {
        scan: { id: 's1', status: 'PENDING', sourceFileName: 'package-lock.json', createdAt: new Date().toISOString(), completedAt: null },
      })
    })

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.upload(within(manifestCard()).getByLabelText('Choose package.json'), jsonFile('package.json'))
    await user.click(startButton())

    await scanQueued()
    expect(sent).toEqual(['lockfile', 'manifest'])
  })

  it('shows the file size once a file is chosen', async () => {
    const { user } = await openProject()
    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), fileOfSize('package-lock.json', 212 * 1024))
    expect(within(lockfileCard()).getByText('212 KB')).toBeInTheDocument()
  })

  it('rejects a file that is not .json before uploading anything', async () => {
    const { server, user } = await openProject()

    // Windows hides known extensions, so "package-lock.json" can really be "package-lock.json.txt".
    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json.txt'))

    expect(within(lockfileCard()).getByText('Only .json files can be uploaded.')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
    expect(server.requests.filter((r) => r.includes('/scans'))).toEqual([])
  })

  it('rejects a file over 5 MB with its size', async () => {
    const { user } = await openProject()
    await user.upload(within(manifestCard()).getByLabelText('Choose package.json'), fileOfSize('package.json', 7.4 * MB))
    expect(within(manifestCard()).getByText('This file is 7.4 MB. The limit is 5 MB.')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
  })

  it('accepts a file of exactly 5 MB', async () => {
    const { user } = await openProject()
    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), fileOfSize('package-lock.json', 5 * MB))
    expect(within(lockfileCard()).queryByText(/limit/)).not.toBeInTheDocument()
    expect(startButton()).toBeEnabled()
  })

  it('removing a file clears its error and puts focus back on the chooser', async () => {
    const { user } = await openProject()
    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('lock.txt'))

    await user.click(within(lockfileCard()).getByRole('button', { name: 'Remove lock.txt' }))

    expect(within(lockfileCard()).queryByText('Only .json files can be uploaded.')).not.toBeInTheDocument()
    expect(within(lockfileCard()).getByLabelText('Choose package-lock.json')).toHaveFocus()
    expect(startButton()).toBeEnabled()
  })

  it('asks for the lockfile when Start scan is pressed without one', async () => {
    const { server, user } = await openProject()

    await user.click(startButton())

    expect(within(lockfileCard()).getByText('Choose your package-lock.json file.')).toBeInTheDocument()
    expect(server.requests.filter((r) => r.includes('/scans'))).toEqual([])

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    expect(within(lockfileCard()).queryByText('Choose your package-lock.json file.')).not.toBeInTheDocument()
  })

  it("shows the server's message under the file it is about", async () => {
    const { server, projectId, user } = await openProject()

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.upload(within(manifestCard()).getByLabelText('Choose package.json'), jsonFile('package.json', '{"name": "shop",}'))
    await user.click(startButton())

    expect(await within(manifestCard()).findByText("This file isn't valid JSON.")).toBeInTheDocument()
    expect(within(lockfileCard()).queryByText(/valid JSON|limit|Only .json|Choose your/)).not.toBeInTheDocument()
    expect(server.scanFileNames(projectId)).toEqual([])

    // "Fix it, or remove it to scan the lockfile alone" (wireframe 4).
    expect(startButton()).toBeDisabled()
    await user.click(within(manifestCard()).getByRole('button', { name: 'Remove package.json' }))
    await user.click(startButton())
    await scanQueued()
  })

  it("shows the server's 413 under the file", async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () =>
      server.json(413, { error: 'File too large', details: [{ field: 'lockfile', message: 'This file is over the 5 MB limit.' }] }),
    )

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await within(lockfileCard()).findByText('This file is over the 5 MB limit.')).toBeInTheDocument()
  })

  it('keeps the files and says so when DepGuard cannot be reached', async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () => 'network-error')

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach DepGuard.")
    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    expect(startButton()).toBeEnabled()
  })

  it('shows "Project not found" if the project was deleted meanwhile', async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () => server.json(404, { error: 'Not found' }))

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
  })

  it('sends you to sign in if the session expired', async () => {
    const { server, user } = await openProject()
    server.expireSession()

    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
