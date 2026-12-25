import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import shared from '../../../test-fixtures/upload-checks.json'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const MB = 1024 * 1024
const LOCKFILE = '{"name":"shop-api","lockfileVersion":3,"packages":{}}'
/** npm 6 format (tracker 7.3). */
const LOCKFILE_V1 = '{"name":"shop-api","lockfileVersion":1,"requires":true,"dependencies":{}}'
const MANIFEST = '{"name":"shop-api","dependencies":{}}'

const jsonFile = (name: string, text: string) => new File([text], name, { type: 'application/json' })

/** A file that reports `bytes` as its size without allocating them. */
function fileOfSize(name: string, bytes: number, text = LOCKFILE) {
  const file = jsonFile(name, text)
  Object.defineProperty(file, 'size', { value: bytes })
  return file
}

/** A file whose content can't be read until `release()`, to test what happens meanwhile. */
function heldFile(name: string, text: string) {
  const file = jsonFile(name, text)
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const bytes = new TextEncoder().encode(text).buffer
  Object.defineProperty(file, 'arrayBuffer', { value: () => gate.then(() => bytes) })
  return { file, release: () => release() }
}

const lockfileCard = () => screen.getByRole('group', { name: 'package-lock.json' })
const manifestCard = () => screen.getByRole('group', { name: 'package.json' })
const startButton = () => screen.getByRole('button', { name: 'Start scan' })
const scanRequests = (server: ReturnType<typeof fakeServer>) => server.requests.filter((r) => r.includes('/scans'))

/** The status region is always on the page, so screen readers announce text put into it. */
const scanQueued = () => waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Scan queued.'))

/** Chooses a file for one card and waits until the browser has checked it. */
async function pick(user: UserEvent, slot: 'lockfile' | 'manifest', file: File) {
  const card = slot === 'lockfile' ? lockfileCard : manifestCard
  const label = slot === 'lockfile' ? 'Choose package-lock.json' : 'Choose package.json'
  await user.upload(within(card()).getByLabelText(label), file)
  await waitFor(() => expect(within(card()).queryByText(/Checking/)).not.toBeInTheDocument())
}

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

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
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

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    await user.click(startButton())

    await scanQueued()
    expect(sent).toEqual(['lockfile', 'manifest'])
  })

  it('queues the scan but says when package.json and the lockfile do not match (tracker 8.2)', async () => {
    const { server, user } = await openProject()
    const warnings = [
      { package: 'express', message: '"express" is in package.json but not in the lockfile, so it wasn\'t scanned.' },
      { package: 'lodash', message: '"lodash": package.json asks for ^4.17.21, but the lockfile has 4.17.20.' },
    ]
    server.override('POST /api/projects/:id/scans', () =>
      server.json(202, {
        scan: { id: 's1', status: 'PENDING', sourceFileName: 'package-lock.json', createdAt: new Date().toISOString(), completedAt: null },
        inventory: { packages: 4, direct: 3, skipped: [] },
        warnings,
      }),
    )

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    await user.click(startButton())

    await scanQueued()
    const box = screen.getByRole('note', { name: "package.json and package-lock.json don't match" })
    expect(within(box).getAllByRole('listitem').map((item) => item.textContent)).toEqual(warnings.map((w) => w.message))
    expect(box).toHaveTextContent('The scan uses package-lock.json. Run npm install, then upload both files again')

    // Choosing the next files clears the old warnings.
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows no warning box when the files match', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    await user.click(startButton())

    await scanQueued()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows the size and lockfile version of a good lockfile', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', fileOfSize('package-lock.json', 212 * 1024))
    expect(within(lockfileCard()).getByText('212 KB, lockfile version 3')).toBeInTheDocument()
  })

  it('rejects a file that is not .json before uploading anything', async () => {
    const { server, user } = await openProject()

    // Windows hides known extensions, so "package-lock.json" can really be "package-lock.json.txt".
    await pick(user, 'lockfile', jsonFile('package-lock.json.txt', LOCKFILE))

    expect(within(lockfileCard()).getByText('Only .json files can be uploaded.')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
    expect(scanRequests(server)).toEqual([])
  })

  it('rejects a file over 5 MB with its size', async () => {
    const { user } = await openProject()
    await pick(user, 'manifest', fileOfSize('package.json', 7.4 * MB, MANIFEST))
    expect(within(manifestCard()).getByText('This file is 7.4 MB. The limit is 5 MB.')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
  })

  it('accepts a file of exactly 5 MB', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', fileOfSize('package-lock.json', 5 * MB))
    expect(within(lockfileCard()).getByText('5 MB, lockfile version 3')).toBeInTheDocument()
    expect(startButton()).toBeEnabled()
  })

  it('shows a JSON error with its line before uploading, and how to go on without package.json', async () => {
    const { server, user } = await openProject()

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', '{\n  "name": "shop",\n}'))

    expect(
      within(manifestCard()).getByText(
        'This file isn\'t valid JSON (line 3: unexpected "}"). Fix it, or remove it to scan the lockfile alone.',
      ),
    ).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
    expect(scanRequests(server)).toEqual([])

    await user.click(within(manifestCard()).getByRole('button', { name: 'Remove package.json' }))
    await user.click(startButton())
    await scanQueued()
  })

  it('spots package.json chosen as the lockfile', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', jsonFile('package.json', MANIFEST))
    expect(
      within(lockfileCard()).getByText('This is a package.json, not a package-lock.json. Choose package-lock.json here.'),
    ).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
  })

  it('accepts a lockfile version 1 but asks for package.json with it before uploading', async () => {
    const { server, projectId, user } = await openProject()
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE_V1))
    expect(within(lockfileCard()).getByText(/lockfile version 1$/)).toBeInTheDocument()

    await user.click(startButton())

    expect(within(manifestCard()).getByText(shared.lockfileV1WithoutManifest.message)).toBeInTheDocument()
    expect(manifestCard()).toHaveFocus()
    expect(scanRequests(server)).toEqual([])

    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    expect(within(manifestCard()).queryByText(shared.lockfileV1WithoutManifest.message)).not.toBeInTheDocument()
    await user.click(startButton())
    await scanQueued()
    expect(server.scanFileNames(projectId)).toEqual(['package-lock.json'])
  })

  it('asks for package.json again if it is removed after a lockfile version 1 was chosen', async () => {
    const { server, user } = await openProject()
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE_V1))
    await user.click(within(manifestCard()).getByRole('button', { name: 'Remove package.json' }))

    await user.click(startButton())

    expect(within(manifestCard()).getByText(shared.lockfileV1WithoutManifest.message)).toBeInTheDocument()
    expect(scanRequests(server)).toEqual([])
  })

  it('shows the server\'s answer to a lockfile version 1 sent without package.json', async () => {
    // The same rule in the fake API as in the real one, so a page that skipped the check would still be told.
    const { projectId } = await openProject()
    const form = new FormData()
    form.append('lockfile', jsonFile('package-lock.json', LOCKFILE_V1))

    const res = await fetch(`/api/projects/${projectId}/scans`, { method: 'POST', body: form, credentials: 'include' })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'Invalid input',
      details: [{ field: 'manifest', message: shared.lockfileV1WithoutManifest.message }],
    })
  })

  it('shows only the result for the file chosen last', async () => {
    const { user } = await openProject()
    const slow = heldFile('old-lock.json', '{ broken')
    await user.upload(within(lockfileCard()).getByLabelText('Choose package-lock.json'), slow.file)
    // While the first file is still being read, the user swaps it for a good one.
    await user.click(within(lockfileCard()).getByRole('button', { name: 'Remove old-lock.json' }))
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))

    slow.release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(within(lockfileCard()).queryByText(/valid JSON/)).not.toBeInTheDocument()
    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    expect(within(lockfileCard()).getByText(/lockfile version 3/)).toBeInTheDocument()
  })

  it('keeps Start scan disabled until every chosen file is checked', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    const slow = heldFile('package.json', MANIFEST)
    await user.upload(within(manifestCard()).getByLabelText('Choose package.json'), slow.file)

    expect(within(manifestCard()).getByText('Checking…')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()

    slow.release()
    await waitFor(() => expect(startButton()).toBeEnabled())
  })

  it('removing a file clears its error and puts focus back on the chooser', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', jsonFile('lock.txt', LOCKFILE))

    await user.click(within(lockfileCard()).getByRole('button', { name: 'Remove lock.txt' }))

    expect(within(lockfileCard()).queryByText('Only .json files can be uploaded.')).not.toBeInTheDocument()
    expect(within(lockfileCard()).getByLabelText('Choose package-lock.json')).toHaveFocus()
    expect(startButton()).toBeEnabled()
  })

  it('asks for the lockfile when Start scan is pressed without one', async () => {
    const { server, user } = await openProject()

    await user.click(startButton())

    expect(within(lockfileCard()).getByText('Choose your package-lock.json file.')).toBeInTheDocument()
    expect(scanRequests(server)).toEqual([])

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    expect(within(lockfileCard()).queryByText('Choose your package-lock.json file.')).not.toBeInTheDocument()
  })

  it("shows the server's message under the file it is about", async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () =>
      server.json(400, {
        error: 'Invalid input',
        details: [{ field: 'manifest', message: 'This is a package-lock.json, not a package.json. Choose package.json here, or remove it.' }],
      }),
    )

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))
    await user.click(startButton())

    expect(await within(manifestCard()).findByText(/This is a package-lock.json, not a package.json/)).toBeInTheDocument()
    expect(within(lockfileCard()).queryByText(/package-lock.json, not|valid JSON|Choose your/)).not.toBeInTheDocument()
    expect(startButton()).toBeDisabled()
  })

  it("shows the server's 413 under the file", async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () =>
      server.json(413, { error: 'File too large', details: [{ field: 'lockfile', message: 'This file is over the 5 MB limit.' }] }),
    )

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await within(lockfileCard()).findByText('This file is over the 5 MB limit.')).toBeInTheDocument()
  })

  it('keeps the files and says so when DepGuard cannot be reached', async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () => 'network-error')

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach DepGuard.")
    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    expect(startButton()).toBeEnabled()
  })

  it('keeps the files and says so when too many scans were started this hour', async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () => server.json(429, { error: 'Too many' }))

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("You've started too many scans in the last hour. Try again later.")
    expect(alert).not.toHaveTextContent('Check your connection')
    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
  })

  it('keeps the chosen files while the person looks at the GitHub tab', async () => {
    const { user } = await openProject()
    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await pick(user, 'manifest', jsonFile('package.json', MANIFEST))

    await user.click(screen.getByRole('tab', { name: 'From GitHub' }))
    expect(screen.queryByRole('group', { name: 'package-lock.json' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Upload files' }))

    expect(within(lockfileCard()).getByText('package-lock.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    expect(within(manifestCard()).getByText('package.json', { selector: '[data-file-name]' })).toBeInTheDocument()
    expect(startButton()).toBeEnabled()
  })

  it('shows "Project not found" if the project was deleted meanwhile', async () => {
    const { server, user } = await openProject()
    server.override('POST /api/projects/:id/scans', () => server.json(404, { error: 'Not found' }))

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
  })

  it('sends you to sign in if the session expired', async () => {
    const { server, user } = await openProject()
    server.expireSession()

    await pick(user, 'lockfile', jsonFile('package-lock.json', LOCKFILE))
    await user.click(startButton())

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
