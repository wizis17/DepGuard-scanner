import { describe, expect, it, vi } from 'vitest'
import { createProject, deleteProject, getProject, listProjects, updateProject } from './projects'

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

describe('deleteProject', () => {
  it('sends DELETE and succeeds on 204', async () => {
    const fetchMock = fetchReturning(new Response(null, { status: 204 }))
    expect(await deleteProject(project.id, fetchMock)).toEqual({ ok: true, value: null })
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${project.id}`, { method: 'DELETE' })
  })
})
