import type { FieldError } from './auth'
import type { QueuedScan, ScanSummary, ScanWarning } from './projects'

/** "Scan a GitHub repository" (tracker 13.4, D49). */
export interface RepoListItem {
  fullName: string
  defaultBranch: string
  pushedAt: string | null
  description: string | null
}

export interface LockfileList {
  repo: string
  branch: string
  commit: string
  lockfiles: string[]
  truncated: boolean
}

export type GitHubConnection = { connected: false } | { connected: true; login: string }

/** `message`: the server's own text (409, 413, 429, 502) or, for a network error, GitHub's "didn't answer". */
export type GitHubResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'invalid'; details: FieldError[] }
  | { ok: false; kind: 'signed-out' }
  | { ok: false; kind: 'not-found' }
  | { ok: false; kind: 'message'; text: string }

const UNAVAILABLE = "GitHub didn't answer. Try again."

async function call<T>(fetchImpl: typeof fetch, url: string, init: RequestInit | undefined, pick: (body: Record<string, unknown>) => T): Promise<GitHubResult<T>> {
  let response: Response
  try {
    response = await fetchImpl(url, init)
  } catch {
    return { ok: false, kind: 'message', text: UNAVAILABLE }
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (response.ok) return { ok: true, value: pick(body) }
  const details = Array.isArray(body.details) ? (body.details as FieldError[]) : []
  if (response.status === 400) return { ok: false, kind: 'invalid', details }
  if (response.status === 401) return { ok: false, kind: 'signed-out' }
  if (response.status === 404) return { ok: false, kind: 'not-found' }
  // 413 says which file in its details; the others put their text in `error`.
  const text = details[0]?.message ?? (typeof body.error === 'string' ? body.error : UNAVAILABLE)
  return { ok: false, kind: 'message', text }
}

const postJson = (body: object): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const projectGitHub = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/github`

export function getConnection(fetchImpl: typeof fetch = fetch) {
  return call(fetchImpl, '/api/github/connection', undefined, (body) => body as unknown as GitHubConnection)
}

export function disconnectGitHub(fetchImpl: typeof fetch = fetch) {
  return call(fetchImpl, '/api/github/connection', { method: 'DELETE' }, () => null)
}

export function listRepos(fetchImpl: typeof fetch = fetch) {
  return call(fetchImpl, '/api/github/repos', undefined, (body) => body.repos as RepoListItem[])
}

export function findLockfiles(projectId: string, body: { repo: string; branch?: string }, fetchImpl: typeof fetch = fetch) {
  return call(fetchImpl, `${projectGitHub(projectId)}/lockfiles`, postJson(body), (answer) => answer as unknown as LockfileList)
}

/** "Scan a repo" on the Projects page (tracker 13.5): the same search, before any project exists. */
export function findRepoLockfiles(body: { repo: string; branch?: string }, fetchImpl: typeof fetch = fetch) {
  return call(fetchImpl, '/api/github/lockfiles', postJson(body), (answer) => answer as unknown as LockfileList)
}

export function startGitHubScan(
  projectId: string,
  body: { repo: string; branch: string; commit: string; path: string },
  fetchImpl: typeof fetch = fetch,
) {
  return call(fetchImpl, `${projectGitHub(projectId)}/scans`, postJson(body), (answer): QueuedScan => ({
    scan: answer.scan as ScanSummary,
    warnings: Array.isArray(answer.warnings) ? (answer.warnings as ScanWarning[]) : [],
  }))
}

/** Where "Connect GitHub" sends the browser; it comes back to this project, or to /projects without one. */
export function connectUrl(projectId?: string) {
  return projectId === undefined ? '/api/github/connect' : `/api/github/connect?projectId=${encodeURIComponent(projectId)}`
}
