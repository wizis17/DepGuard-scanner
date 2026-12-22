import { vi } from 'vitest'
import { checkChosenFile, LOCKFILE_V1_NEEDS_MANIFEST, type Slot } from '../scan-files'

interface Account {
  user: { id: string; name: string; email: string }
  password: string
}

interface FakeScan {
  id: string
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED'
  sourceFileName: string
  createdAt: string
  completedAt: string | null
  findingCount: number
  /** A GitHub import's repo, branch and commit (tracker 13.4); null for an upload. */
  source: { repo: string; ref: string; commit: string } | null
}

/** Tracker 13.4: what the fake GitHub side offers. */
export interface FakeGitHub {
  /** "Connect GitHub" is set up on the server. */
  connect?: boolean
  /** The signed-in user has connected GitHub as this login. */
  connectedAs?: string | null
  repos?: { fullName: string; defaultBranch: string; pushedAt: string | null; description: string | null }[]
  /** What "Find lockfiles" finds. */
  lockfiles?: string[]
}

/** The commit every fake GitHub import is pinned to. */
export const FAKE_COMMIT = 'abc1234def5678abc1234def5678abc1234def56'

interface FakeProject {
  id: string
  ownerId: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
  scans: FakeScan[]
}

interface SeedProject {
  name: string
  description?: string | null
  scans?: (Omit<FakeScan, 'id' | 'findingCount' | 'source'> & { findingCount?: number; source?: FakeScan['source'] })[]
}

/** A JSON body, or the entries of a FormData body (files as File objects). */
type Body = Record<string, unknown>
type Answer = Response | 'network-error'
type Handler = (body: Body, params: Record<string, string>) => Answer | Promise<Answer>

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

/** The backend's per-file checks; test-fixtures/upload-checks.json keeps the two identical. */
async function fileProblem(slot: Slot, file: File): Promise<string | null> {
  const result = await checkChosenFile(slot, file)
  return result.ok ? null : result.message
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const signInRequired = () => json(401, { error: 'Sign in required' })
const notFound = () => json(404, { error: 'Not found' })

/** UUID-shaped ids, predictable in tests. */
function makeIds() {
  let n = 0
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
}

/**
 * Replaces `fetch` with a tiny in-memory version of the API (same status codes and bodies as
 * the backend). `override('POST /api/auth/login', ...)` forces a specific answer, e.g. a 429 or
 * a network error. Projects passed in `projects` belong to the signed-in test user.
 */
export function fakeServer({ signedIn = false, projects: seed = [] as SeedProject[], github = {} as FakeGitHub } = {}) {
  let connectedAs = github.connectedAs ?? null
  const nextId = makeIds()
  const kavtheng: Account = {
    user: { id: 'u1', name: 'Tang KavTheng', email: 'kavtheng@example.com' },
    password: 'correct-horse-1',
  }
  const accounts = new Map([[kavtheng.user.email, kavtheng]])
  let session: Account['user'] | null = signedIn ? kavtheng.user : null
  const overrides = new Map<string, Handler>()
  const requests: string[] = []

  const projects = new Map<string, FakeProject>()
  seed.forEach((p, i) => {
    const at = new Date(Date.UTC(2026, 11, 1 + i)).toISOString()
    const id = nextId()
    projects.set(id, {
      id,
      ownerId: kavtheng.user.id,
      name: p.name,
      description: p.description ?? null,
      createdAt: at,
      updatedAt: at,
      scans: (p.scans ?? []).map((s) => ({ findingCount: 0, source: null, ...s, id: nextId() })),
    })
  })

  const summary = ({ ownerId: _owner, scans, ...p }: FakeProject) => {
    const newest = scans[0]
    const linkedRepo = newest?.source ? { repo: newest.source.repo, ref: newest.source.ref, path: newest.sourceFileName } : null
    return { ...p, lastScanAt: newest?.createdAt ?? null, linkedRepo }
  }
  /** The backend's lockfile search, for any repo link. */
  const lockfilesAnswer = (repo: unknown, branch: unknown) => {
    const name = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(repo ?? '').trim())?.[1]
    if (!name) return json(400, { error: 'Invalid input', details: [{ field: 'repo', message: 'Paste a GitHub repository link, like https://github.com/owner/repo.' }] })
    const chosen = typeof branch === 'string' && branch.trim() ? branch.trim() : 'main'
    return json(200, { repo: name, branch: chosen, commit: FAKE_COMMIT, lockfiles: github.lockfiles ?? ['package-lock.json'], truncated: false })
  }
  const mine = (id: string) => {
    const project = projects.get(id)
    return project && session && project.ownerId === session.id ? project : undefined
  }
  const cleanDescription = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const nameError = (name: unknown) =>
    typeof name !== 'string' || !name.trim() ? { field: 'name', message: 'Enter a project name' } : null

  const routes: Record<string, Handler> = {
    'GET /api/health': () => json(200, { status: 'ok' }),
    'GET /api/health/db': () => json(200, { status: 'ok', database: 'connected' }),

    'GET /api/auth/me': () => (session ? json(200, { user: session }) : signInRequired()),
    // Tracker 13.3: GitHub sign-in isn't set up unless a test says so.
    'GET /api/auth/providers': () => json(200, { github: false, githubConnect: github.connect === true }),

    // Tracker 13.4: GitHub imports and "Connect GitHub".
    'GET /api/github/connection': () => {
      if (!github.connect) return notFound()
      if (!session) return signInRequired()
      return json(200, connectedAs ? { connected: true, login: connectedAs } : { connected: false })
    },
    'DELETE /api/github/connection': () => {
      if (!github.connect) return notFound()
      if (!session) return signInRequired()
      connectedAs = null
      return new Response(null, { status: 204 })
    },
    'GET /api/github/repos': () => {
      if (!github.connect) return notFound()
      if (!session) return signInRequired()
      if (!connectedAs) return json(409, { error: 'Connect GitHub first' })
      return json(200, { repos: github.repos ?? [] })
    },
    'POST /api/projects/:id/github/lockfiles': ({ repo, branch }, { id }) => {
      if (!session) return signInRequired()
      if (!mine(id!)) return notFound()
      return lockfilesAnswer(repo, branch)
    },
    // Tracker 13.5: "Scan a repo" on the Projects page looks before a project exists.
    'POST /api/github/lockfiles': ({ repo, branch }) => (session ? lockfilesAnswer(repo, branch) : signInRequired()),
    'POST /api/projects/:id/github/scans': ({ repo, branch, commit, path }, { id }) => {
      if (!session) return signInRequired()
      const project = mine(id!)
      if (!project) return notFound()
      const scan: FakeScan = {
        id: nextId(),
        status: 'PENDING',
        sourceFileName: String(path),
        createdAt: new Date().toISOString(),
        completedAt: null,
        findingCount: 0,
        source: { repo: String(repo), ref: String(branch), commit: String(commit) },
      }
      project.scans.unshift(scan)
      return json(202, { scan, inventory: { packages: 4, direct: 3, skipped: [] }, warnings: [] })
    },
    'POST /api/auth/login': ({ email, password }) => {
      const account = accounts.get(String(email ?? '').trim().toLowerCase())
      if (!account || account.password !== password) return json(401, { error: 'Incorrect email or password' })
      session = account.user
      return json(200, { user: session })
    },
    'POST /api/auth/register': ({ name, email, password }) => {
      const key = String(email).trim().toLowerCase()
      if (accounts.has(key)) return json(409, { error: 'An account with this email already exists' })
      const account = { user: { id: `u${accounts.size + 1}`, name: String(name).trim(), email: key }, password: String(password) }
      accounts.set(key, account)
      session = account.user
      return json(201, { user: session })
    },
    'POST /api/auth/logout': () => {
      if (!session) return signInRequired()
      session = null
      return new Response(null, { status: 204 })
    },

    'GET /api/projects': () => {
      if (!session) return signInRequired()
      const list = [...projects.values()]
        .filter((p) => p.ownerId === session!.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return json(200, { projects: list.map(summary) })
    },
    'POST /api/projects': ({ name, description }) => {
      if (!session) return signInRequired()
      const error = nameError(name)
      if (error) return json(400, { error: 'Invalid input', details: [error] })
      const now = new Date().toISOString()
      const project: FakeProject = {
        id: nextId(),
        ownerId: session.id,
        name: String(name).trim(),
        description: cleanDescription(description),
        createdAt: now,
        updatedAt: now,
        scans: [],
      }
      projects.set(project.id, project)
      return json(201, { project: summary(project) })
    },
    'GET /api/projects/:id': (_body, { id }) => {
      if (!session) return signInRequired()
      const project = mine(id!)
      return project ? json(200, { project: { ...summary(project), scans: project.scans } }) : notFound()
    },
    'PATCH /api/projects/:id': (body, { id }) => {
      if (!session) return signInRequired()
      const project = mine(id!)
      if (!project) return notFound()
      if ('name' in body) {
        const error = nameError(body.name)
        if (error) return json(400, { error: 'Invalid input', details: [error] })
        project.name = String(body.name).trim()
      }
      if ('description' in body) project.description = cleanDescription(body.description)
      project.updatedAt = new Date().toISOString()
      return json(200, { project: summary(project) })
    },
    'DELETE /api/projects/:id': (_body, { id }) => {
      if (!session) return signInRequired()
      if (!mine(id!)) return notFound()
      projects.delete(id!)
      return new Response(null, { status: 204 })
    },
    // Tracker 11.2. The real counts come from the backend; page tests that need them override these.
    'GET /api/projects/:id/history': (_body, { id }) => {
      if (!session) return signInRequired()
      const project = mine(id!)
      if (!project) return notFound()
      const scans = project.scans.map((s) => ({ ...s, packageCount: 0, uncheckedCount: 0, previousScanId: null, sincePrevious: null }))
      return json(200, { scans })
    },
    'GET /api/scans/:id/compare': () => (session ? notFound() : signInRequired()),
    // Tracker 12.1. A scan with no packages or findings; page tests that need them override these.
    'GET /api/scans/:id': (_body, { id }) => {
      if (!session) return signInRequired()
      const owner = [...projects.values()].find((p) => p.ownerId === session!.id && p.scans.some((s) => s.id === id))
      const scan = owner?.scans.find((s) => s.id === id)
      if (!owner || !scan) return notFound()
      return json(200, {
        scan: {
          id: scan.id,
          projectId: owner.id,
          projectName: owner.name,
          status: scan.status,
          sourceFileName: scan.sourceFileName,
          source: scan.source,
          createdAt: scan.createdAt,
          completedAt: scan.completedAt,
          errorMessage: null,
          packages: { total: 0, direct: 0, unchecked: 0, skipped: 0 },
          severityCounts: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 },
          findingCount: scan.findingCount,
        },
      })
    },
    // Tracker 12.4: a new queued scan with the same file name, like the backend's "Scan again".
    'POST /api/scans/:id/rescan': (_body, { id }) => {
      if (!session) return signInRequired()
      const project = [...projects.values()].find((p) => p.ownerId === session!.id && p.scans.some((s) => s.id === id))
      const earlier = project?.scans.find((s) => s.id === id)
      if (!project || !earlier) return notFound()
      if (earlier.status === 'PENDING' || earlier.status === 'RUNNING') return json(409, { error: "This scan hasn't finished yet. Wait for it to end, then scan again." })
      const scan: FakeScan = { id: nextId(), status: 'PENDING', sourceFileName: earlier.sourceFileName, createdAt: new Date().toISOString(), completedAt: null, findingCount: 0, source: earlier.source }
      project.scans.unshift(scan)
      return json(202, { scan })
    },
    // Tracker 13.2: the report file, with the backend's checks and file name (a small stand-in body).
    'GET /api/scans/:id/report': (_body, { id, format }) => {
      if (!session) return signInRequired()
      const owner = [...projects.values()].find((p) => p.ownerId === session!.id && p.scans.some((s) => s.id === id))
      const scan = owner?.scans.find((s) => s.id === id)
      if (!owner || !scan) return notFound()
      if (format !== 'csv' && format !== 'pdf') return json(400, { error: 'Invalid input', details: [{ field: 'format', message: 'Use csv or pdf.' }] })
      if (scan.status !== 'COMPLETED' && scan.status !== 'PARTIAL') {
        return json(409, { error: 'The report is available once the scan has finished (completed or partial).' })
      }
      const slug = owner.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'report'
      const filename = `depguard-${slug}-${scan.createdAt.slice(0, 10)}.${format}`
      return new Response(new Blob([format === 'pdf' ? '%PDF-1.7' : 'severity,package']), {
        status: 200,
        headers: { 'Content-Type': format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` },
      })
    },
    // Tracker 12.2. Page tests that open a finding override this.
    'GET /api/findings/:id': () => (session ? notFound() : signInRequired()),
    'GET /api/scans/:id/findings': (_body, { id }) => {
      if (!session) return signInRequired()
      const known = [...projects.values()].some((p) => p.ownerId === session!.id && p.scans.some((s) => s.id === id))
      return known ? json(200, { findings: [] }) : notFound()
    },
    'POST /api/projects/:id/scans': async ({ lockfile, manifest }, { id }) => {
      if (!session) return signInRequired()
      const project = mine(id!)
      if (!project) return notFound()
      const files = Object.entries({ lockfile, manifest }).filter((entry): entry is [string, File] => entry[1] instanceof File)
      const tooBig = files.find(([, file]) => file.size > MAX_UPLOAD_BYTES)
      if (tooBig) {
        return json(413, { error: 'File too large', details: [{ field: tooBig[0], message: 'This file is over the 5 MB limit.' }] })
      }
      const details = []
      if (!(lockfile instanceof File)) details.push({ field: 'lockfile', message: 'Choose your package-lock.json file.' })
      for (const [field, file] of files) {
        const message = await fileProblem(field as Slot, file)
        if (message) details.push({ field, message })
      }
      if (lockfile instanceof File && !(manifest instanceof File) && details.length === 0) {
        const check = await checkChosenFile('lockfile', lockfile)
        if (check.ok && check.lockfileVersion === 1) details.push({ field: 'manifest', message: LOCKFILE_V1_NEEDS_MANIFEST })
      }
      if (details.length) return json(400, { error: 'Invalid input', details })
      const scan: FakeScan = {
        id: nextId(),
        status: 'PENDING',
        sourceFileName: (lockfile as File).name,
        createdAt: new Date().toISOString(),
        completedAt: null,
        findingCount: 0,
        source: null,
      }
      project.scans.unshift(scan)
      // Same shape as the API. The package.json check (tracker 8.2) runs only on the server;
      // page tests that need warnings override this answer.
      return json(202, { scan, inventory: { packages: 0, direct: 0, skipped: [] }, warnings: [] })
    },
  }

  /** Finds the handler for "METHOD /path", matching `:id` segments. */
  function match(method: string, path: string): { key: string; params: Record<string, string> } | undefined {
    for (const key of [...overrides.keys(), ...Object.keys(routes)]) {
      const [m, pattern] = key.split(' ') as [string, string]
      if (m !== method) continue
      const want = pattern.split('/')
      const got = path.split('/')
      if (want.length !== got.length) continue
      const params: Record<string, string> = {}
      if (want.every((part, i) => (part.startsWith(':') ? ((params[part.slice(1)] = decodeURIComponent(got[i]!)), true) : part === got[i]))) {
        return { key, params }
      }
    }
    return undefined
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const path = String(input)
      requests.push(`${method} ${path}`)
      const body: Body =
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as Body)
          : init?.body instanceof FormData
            ? Object.fromEntries(init.body.entries())
            : {}
      // Query parameters (e.g. ?with=) are handed to the handler with the path parameters.
      const [pathname = path, search = ''] = path.split('?')
      const found = match(method, pathname)
      const handler = found && (overrides.get(found.key) ?? routes[found.key])
      const params = found ? { ...Object.fromEntries(new URLSearchParams(search)), ...found.params } : {}
      const answer = handler ? await handler(body, params) : notFound()
      if (answer === 'network-error') throw new TypeError('Failed to fetch')
      return answer
    }),
  )

  return {
    json,
    requests,
    override(route: string, handler: Handler) {
      overrides.set(route, handler)
    },
    /** Back to the normal answer for `route`. */
    restore(route: string) {
      overrides.delete(route)
    },
    /** What the backend's scan run does to the project's newest scan (D36). */
    runScan(projectId: string, { status, findingCount = 0 }: { status: FakeScan['status']; findingCount?: number }) {
      const scan = projects.get(projectId)!.scans[0]!
      Object.assign(scan, { status, findingCount, completedAt: status === 'PENDING' || status === 'RUNNING' ? null : new Date().toISOString() })
    },
    /** The session cookie stops working (expired), as if a day had passed. */
    expireSession() {
      session = null
    },
    get session() {
      return session
    },
    projectNames() {
      return [...projects.values()].map((p) => p.name)
    },
    projectIds() {
      return [...projects.keys()]
    },
    scanIds(projectId: string) {
      return projects.get(projectId)?.scans.map((s) => s.id) ?? []
    },
    scanFileNames(projectId: string) {
      return projects.get(projectId)?.scans.map((s) => s.sourceFileName) ?? []
    },
    projectName(projectId: string) {
      return projects.get(projectId)?.name
    },
    /** Newest first. */
    scanSources(projectId: string) {
      return projects.get(projectId)?.scans.map((s) => s.source) ?? []
    },
  }
}
