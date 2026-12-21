import { describe, expect, it, vi } from 'vitest'
import { createProject, deleteProject, downloadReport, getProject, listProjects, rescan, startScan, updateProject } from './projects'

const project = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'shop-api',
  description: 'Orders and payments API',
  createdAt: '2026-12-08T09:00:00.000Z',
  updatedAt: '2026-12-08T09:00:00.000Z',
  lastScanAt: null,
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function fetchReturning(response: Response | 'network-error') {
  return vi.fn(async () => {
    if (response === 'network-error') throw new TypeError('Failed to fetch')
    return response
  })
}

describe('listProjects', () => {
  it('returns the projects', async () => {
    const fetchMock = fetchReturning(json(200, { projects: [project] }))
    expect(await listProjects(fetchMock)).toEqual({ ok: true, value: [project] })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects', undefined)
  })

  it('reports a signed-out session on 401', async () => {
    expect(await listProjects(fetchReturning(json(401, { error: 'Sign in required' })))).toEqual({
      ok: false,
      kind: 'signed-out',
    })
  })

  it('reports the server as unavailable on a network error or 5xx', async () => {
    expect(await listProjects(fetchReturning('network-error'))).toEqual({ ok: false, kind: 'unavailable' })
    expect(await listProjects(fetchReturning(json(500, { error: 'Internal server error' })))).toEqual({
      ok: false,
      kind: 'unavailable',
    })
  })
})

describe('createProject', () => {
  it('posts the name and description as JSON', async () => {
    const fetchMock = fetchReturning(json(201, { project }))

    const result = await createProject({ name: 'shop-api', description: 'Orders and payments API' }, fetchMock)

    expect(result).toEqual({ ok: true, value: project })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'shop-api', description: 'Orders and payments API' }),
    })
  })

  it('returns the field messages on 400', async () => {
    const details = [{ field: 'name', message: 'Enter a project name' }]
    const result = await createProject({ name: '', description: '' }, fetchReturning(json(400, { error: 'Invalid input', details })))
    expect(result).toEqual({ ok: false, kind: 'invalid', details })
  })
})

describe('getProject', () => {
  it('returns the project with its scans', async () => {
    const detail = { ...project, scans: [] }
    const fetchMock = fetchReturning(json(200, { project: detail }))
    expect(await getProject(project.id, fetchMock)).toEqual({ ok: true, value: detail })
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${project.id}`, undefined)
  })

  it('reports not-found on 404', async () => {
    expect(await getProject(project.id, fetchReturning(json(404, { error: 'Not found' })))).toEqual({
      ok: false,
      kind: 'not-found',
    })
  })

  it('encodes the id so it cannot change the path', async () => {
    const fetchMock = fetchReturning(json(404, { error: 'Not found' }))
    await getProject('../auth/me', fetchMock)
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/..%2Fauth%2Fme', undefined)
  })
})

describe('updateProject', () => {
  it('sends only the changes with PATCH', async () => {
    const fetchMock = fetchReturning(json(200, { project: { ...project, name: 'shop-api-v2' } }))

    const result = await updateProject(project.id, { name: 'shop-api-v2' }, fetchMock)

    expect(result).toEqual({ ok: true, value: { ...project, name: 'shop-api-v2' } })
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'shop-api-v2' }),
    })
  })
})

describe('startScan', () => {
  const scan = {
    id: '22222222-2222-4222-8222-222222222222',
    status: 'PENDING',
    sourceFileName: 'package-lock.json',
    createdAt: '2026-12-08T09:05:00.000Z',
    completedAt: null,
  }
  const lockfile = new File(['{"lockfileVersion":3}'], 'package-lock.json', { type: 'application/json' })
  const manifest = new File(['{"name":"shop"}'], 'package.json', { type: 'application/json' })

  it('posts the files as multipart form data and returns the queued scan on 202', async () => {
    const fetchMock = fetchReturning(json(202, { scan, warnings: [] }))

    const result = await startScan(project.id, { lockfile, manifest }, fetchMock)

    expect(result).toEqual({ ok: true, value: { scan, warnings: [] } })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`/api/projects/${project.id}/scans`)
    expect(init.method).toBe('POST')
    // No Content-Type header: the browser must set it, with the multipart boundary.
    expect(init.headers).toBeUndefined()
    const form = init.body as FormData
    expect(form.get('lockfile')).toBe(lockfile)
    expect(form.get('manifest')).toBe(manifest)
  })

  it('returns the warnings about package.json not matching the lockfile (tracker 8.2)', async () => {
    const warnings = [{ package: 'lodash', message: '"lodash": package.json asks for ^4.17.21, but the lockfile has 4.17.20.' }]
    const result = await startScan(project.id, { lockfile, manifest }, fetchReturning(json(202, { scan, warnings })))
    expect(result).toEqual({ ok: true, value: { scan, warnings } })
  })

  it('treats a 202 without a warnings list as no warnings', async () => {
    const result = await startScan(project.id, { lockfile, manifest }, fetchReturning(json(202, { scan })))
    expect(result).toEqual({ ok: true, value: { scan, warnings: [] } })
  })

  it('leaves package.json out when there is none', async () => {
    const fetchMock = fetchReturning(json(202, { scan }))
    await startScan(project.id, { lockfile, manifest: null }, fetchMock)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect([...(init.body as FormData).keys()]).toEqual(['lockfile'])
  })

  it('returns the per-file messages on 400 and on 413 (file too large)', async () => {
    const details = [{ field: 'manifest', message: 'This file is over the 5 MB limit.' }]
    for (const status of [400, 413]) {
      const result = await startScan(project.id, { lockfile, manifest }, fetchReturning(json(status, { error: 'x', details })))
      expect(result).toEqual({ ok: false, kind: 'invalid', details })
    }
  })

  it('encodes the project id', async () => {
    const fetchMock = fetchReturning(json(404, { error: 'Not found' }))
    expect(await startScan('../auth', { lockfile, manifest: null }, fetchMock)).toEqual({ ok: false, kind: 'not-found' })
    expect(fetchMock.mock.calls[0]?.[0 as never]).toBe('/api/projects/..%2Fauth/scans')
  })
})

describe('deleteProject', () => {
  it('sends DELETE and succeeds on 204', async () => {
    const fetchMock = fetchReturning(new Response(null, { status: 204 }))
    expect(await deleteProject(project.id, fetchMock)).toEqual({ ok: true, value: null })
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${project.id}`, { method: 'DELETE' })
  })
})

describe('rescan (tracker 12.4)', () => {
  const scanId = '44444444-4444-4444-8444-444444444444'
  const queued = { id: '55555555-5555-4555-8555-555555555555', status: 'PENDING', sourceFileName: 'package-lock.json', createdAt: '2026-12-18T09:00:00.000Z', completedAt: null, findingCount: 0 }

  it('posts to the scan and returns the new queued scan on 202', async () => {
    const fetchMock = fetchReturning(json(202, { scan: queued }))

    expect(await rescan(scanId, fetchMock)).toEqual({ ok: true, value: queued })

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`/api/scans/${scanId}/rescan`)
    expect(init.method).toBe('POST')
    expect(init.body).toBeUndefined()
  })

  it('tells the failures apart: signed out, gone, still running, unavailable', async () => {
    expect(await rescan(scanId, fetchReturning(json(401, { error: 'Sign in required' })))).toEqual({ ok: false, kind: 'signed-out' })
    expect(await rescan(scanId, fetchReturning(json(404, { error: 'Not found' })))).toEqual({ ok: false, kind: 'not-found' })
    expect(await rescan(scanId, fetchReturning(json(409, { error: 'busy' })))).toEqual({ ok: false, kind: 'conflict' })
    expect(await rescan(scanId, fetchReturning(json(500, {})))).toEqual({ ok: false, kind: 'unavailable' })
    expect(await rescan(scanId, fetchReturning('network-error'))).toEqual({ ok: false, kind: 'unavailable' })
  })

  it('encodes the id, so a crafted one cannot change the path', async () => {
    const fetchMock = fetchReturning(json(202, { scan: queued }))
    await rescan('a/../b', fetchMock)
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/api/scans/a%2F..%2Fb/rescan')
  })
})

describe('downloadReport (tracker 13.2)', () => {
  // A string body: jsdom's Blob isn't the Blob Node's Response reads.
  const file = (headers: Record<string, string>) => new Response('%PDF-1.7', { status: 200, headers: { 'Content-Type': 'application/pdf', ...headers } })

  it("asks for the format and gives the file with the server's name for it", async () => {
    const fetchMock = fetchReturning(file({ 'Content-Disposition': 'attachment; filename="depguard-shop-api-2026-12-01.pdf"' }))

    const result = await downloadReport('scan-1', 'pdf', fetchMock)

    expect(fetchMock).toHaveBeenCalledWith('/api/scans/scan-1/report?format=pdf', undefined)
    if (!result.ok) throw new Error('expected a file')
    expect(result.value.filename).toBe('depguard-shop-api-2026-12-01.pdf')
    expect(await result.value.blob.text()).toBe('%PDF-1.7')
  })

  it('falls back to a plain name when the server gives none', async () => {
    const result = await downloadReport('scan-1', 'csv', fetchReturning(file({})))

    expect(result.ok && result.value.filename).toBe('depguard-report.csv')
  })

  it('reports the failures like the other calls', async () => {
    expect(await downloadReport('s', 'csv', fetchReturning(json(401, {})))).toEqual({ ok: false, kind: 'signed-out' })
    expect(await downloadReport('s', 'csv', fetchReturning(json(404, {})))).toEqual({ ok: false, kind: 'not-found' })
    expect(await downloadReport('s', 'csv', fetchReturning(json(409, {})))).toEqual({ ok: false, kind: 'conflict' })
    expect(await downloadReport('s', 'csv', fetchReturning(json(500, {})))).toEqual({ ok: false, kind: 'unavailable' })
    expect(await downloadReport('s', 'csv', fetchReturning('network-error'))).toEqual({ ok: false, kind: 'unavailable' })
    expect(await downloadReport('s', 'csv', fetchReturning(json(429, {})))).toEqual({ ok: false, kind: 'too-many' })
  })

  it('reports the server as unavailable when the connection drops while the file comes in', async () => {
    const cut = { ok: true, status: 200, headers: new Headers(), blob: () => Promise.reject(new TypeError('network error')) } as unknown as Response

    expect(await downloadReport('s', 'pdf', fetchReturning(cut))).toEqual({ ok: false, kind: 'unavailable' })
  })
})
