import { describe, expect, it, vi } from 'vitest'
import { connectUrl, disconnectGitHub, findLockfiles, findRepoLockfiles, getConnection, listRepos, startGitHubScan } from './github'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const SHA = 'a'.repeat(40)

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function fetchReturning(response: Response | 'network-error') {
  return vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
    if (response === 'network-error') throw new TypeError('Failed to fetch')
    return response
  })
}

describe('GitHub API calls (tracker 13.4, D49)', () => {
  it('reads the connection', async () => {
    const fetchMock = fetchReturning(json(200, { connected: true, login: 'alice' }))
    expect(await getConnection(fetchMock)).toEqual({ ok: true, value: { connected: true, login: 'alice' } })
    expect(fetchMock).toHaveBeenCalledWith('/api/github/connection', undefined)
  })

  it('disconnects', async () => {
    const fetchMock = fetchReturning(new Response(null, { status: 204 }))
    expect(await disconnectGitHub(fetchMock)).toEqual({ ok: true, value: null })
    expect(fetchMock).toHaveBeenCalledWith('/api/github/connection', { method: 'DELETE' })
  })

  it('lists the repos', async () => {
    const repos = [{ fullName: 'alice/shop', defaultBranch: 'main', pushedAt: null, description: null }]
    expect(await listRepos(fetchReturning(json(200, { repos })))).toEqual({ ok: true, value: repos })
  })

  it('finds lockfiles with the link and branch', async () => {
    const list = { repo: 'octo/shop', branch: 'main', commit: SHA, lockfiles: ['package-lock.json'], truncated: false }
    const fetchMock = fetchReturning(json(200, list))

    expect(await findLockfiles(PROJECT, { repo: 'octo/shop', branch: 'dev' }, fetchMock)).toEqual({ ok: true, value: list })
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${PROJECT}/github/lockfiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo: 'octo/shop', branch: 'dev' }),
    })
  })

  it('starts a scan and keeps its warnings', async () => {
    const scan = { id: 's1', status: 'PENDING', sourceFileName: 'package-lock.json', createdAt: 'x', completedAt: null, findingCount: 0, source: null }
    const fetchMock = fetchReturning(json(202, { scan, warnings: [{ package: 'a', message: 'm' }] }))
    const body = { repo: 'octo/shop', branch: 'main', commit: SHA, path: 'package-lock.json' }

    expect(await startGitHubScan(PROJECT, body, fetchMock)).toEqual({ ok: true, value: { scan, warnings: [{ package: 'a', message: 'm' }] } })
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/projects/${PROJECT}/github/scans`)
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual(body)
  })

  it('gives field problems on 400', async () => {
    const details = [{ field: 'repo', message: 'Paste a GitHub repository link, like https://github.com/owner/repo.' }]
    expect(await findLockfiles(PROJECT, { repo: 'x' }, fetchReturning(json(400, { error: 'Invalid input', details })))).toEqual({
      ok: false,
      kind: 'invalid',
      details,
    })
  })

  it.each([401, 404])('maps %i like the other API calls', async (status) => {
    const result = await listRepos(fetchReturning(json(status, { error: 'x' })))
    expect(result).toEqual({ ok: false, kind: status === 401 ? 'signed-out' : 'not-found' })
  })

  it.each([
    [409, 'Your GitHub connection has expired. Connect again.'],
    [413, 'This file is over the 5 MB limit.'],
    [429, "GitHub's request limit is used up until 13:05 UTC."],
    [502, "GitHub didn't answer. Try again."],
  ])('gives the server text for %i', async (status, text) => {
    const body = status === 413 ? { error: 'File too large', details: [{ field: 'lockfile', message: text }] } : { error: text }
    expect(await listRepos(fetchReturning(json(status, body)))).toEqual({ ok: false, kind: 'message', text })
  })

  it('says GitHub could not be reached on a network error', async () => {
    expect(await listRepos(fetchReturning('network-error'))).toEqual({ ok: false, kind: 'message', text: "GitHub didn't answer. Try again." })
  })

  it('builds the connect link for a project', () => {
    expect(connectUrl('a b')).toBe('/api/github/connect?projectId=a%20b')
  })
})

describe('"Scan a repo" on the Projects page (tracker 13.5)', () => {
  it('finds lockfiles without a project', async () => {
    const list = { repo: 'octo/shop', branch: 'main', commit: SHA, lockfiles: ['package-lock.json'], truncated: false }
    const fetchMock = fetchReturning(json(200, list))

    expect(await findRepoLockfiles({ repo: 'octo/shop' }, fetchMock)).toEqual({ ok: true, value: list })
    expect(fetchMock).toHaveBeenCalledWith('/api/github/lockfiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo: 'octo/shop' }),
    })
  })

  it('connects GitHub and comes back to the Projects page when no project is given', () => {
    expect(connectUrl()).toBe('/api/github/connect')
  })
})
