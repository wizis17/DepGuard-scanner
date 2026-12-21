import { describe, expect, it, vi } from 'vitest'
import { getCurrentUser, getProviders, signIn, signOut, signUp } from './auth'

const user = { id: 'u1', name: 'Tang KavTheng', email: 'kavtheng@example.com' }

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function fetchReturning(response: Response | 'network-error') {
  return vi.fn(async () => {
    if (response === 'network-error') throw new TypeError('Failed to fetch')
    return response
  })
}

describe('signIn', () => {
  it('posts the email and password as JSON and returns the user', async () => {
    const fetchMock = fetchReturning(json(200, { user }))

    const result = await signIn('kavtheng@example.com', 'correct-horse-1', fetchMock)

    expect(result).toEqual({ ok: true, user })
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kavtheng@example.com', password: 'correct-horse-1' }),
    })
  })

  it('reports wrong credentials on 401', async () => {
    const result = await signIn('a@b.co', 'x', fetchReturning(json(401, { error: 'Incorrect email or password' })))
    expect(result).toEqual({ ok: false, kind: 'wrong-credentials' })
  })

  it('returns the field messages on 400', async () => {
    const details = [{ field: 'password', message: 'Enter your password' }]
    const result = await signIn('a@b.co', '', fetchReturning(json(400, { error: 'Invalid input', details })))
    expect(result).toEqual({ ok: false, kind: 'invalid', details })
  })

  it("passes on the server's message on 429", async () => {
    const message = 'Too many attempts. Try again in 15 minutes.'
    const result = await signIn('a@b.co', 'x', fetchReturning(json(429, { error: message })))
    expect(result).toEqual({ ok: false, kind: 'rate-limited', message })
  })

  it('reports the server as unavailable on a network error or a 5xx', async () => {
    expect(await signIn('a@b.co', 'x', fetchReturning('network-error'))).toEqual({ ok: false, kind: 'unavailable' })
    expect(await signIn('a@b.co', 'x', fetchReturning(new Response('', { status: 502 })))).toEqual({
      ok: false,
      kind: 'unavailable',
    })
  })
})

describe('signUp', () => {
  it('posts name, email and password and returns the user on 201', async () => {
    const fetchMock = fetchReturning(json(201, { user }))

    const result = await signUp({ name: 'Tang KavTheng', email: 'kavtheng@example.com', password: 'pw-123456' }, fetchMock)

    expect(result).toEqual({ ok: true, user })
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tang KavTheng', email: 'kavtheng@example.com', password: 'pw-123456' }),
    })
  })

  it('reports a taken email on 409', async () => {
    const result = await signUp(
      { name: 'A', email: 'a@b.co', password: 'pw-123456' },
      fetchReturning(json(409, { error: 'An account with this email already exists' })),
    )
    expect(result).toEqual({ ok: false, kind: 'email-taken' })
  })
})

describe('getCurrentUser', () => {
  it('returns the user when the session is valid', async () => {
    const fetchMock = fetchReturning(json(200, { user }))
    expect(await getCurrentUser(fetchMock)).toEqual(user)
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me')
  })

  it('returns null when not signed in or the server cannot be reached', async () => {
    expect(await getCurrentUser(fetchReturning(json(401, { error: 'Sign in required' })))).toBeNull()
    expect(await getCurrentUser(fetchReturning('network-error'))).toBeNull()
  })
})

describe('signOut', () => {
  it('posts to /api/auth/logout and returns true on 204', async () => {
    const fetchMock = fetchReturning(new Response(null, { status: 204 }))
    expect(await signOut(fetchMock)).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' })
  })

  it('treats 401 as already signed out', async () => {
    expect(await signOut(fetchReturning(json(401, { error: 'Sign in required' })))).toBe(true)
  })

  it('returns false when the server cannot be reached (the cookie is still set)', async () => {
    expect(await signOut(fetchReturning('network-error'))).toBe(false)
  })
})

describe('getProviders (tracker 13.3)', () => {
  it('says whether GitHub sign-in is set up', async () => {
    const fetchMock = fetchReturning(json(200, { github: true }))

    expect(await getProviders(fetchMock)).toEqual({ github: true, githubConnect: false })
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/providers')
  })

  it('offers no GitHub button when the server fails or is out of reach', async () => {
    const none = { github: false, githubConnect: false }
    expect(await getProviders(fetchReturning(json(500, {})))).toEqual(none)
    expect(await getProviders(fetchReturning('network-error'))).toEqual(none)
    expect(await getProviders(fetchReturning(json(200, { github: 'yes', githubConnect: 'yes' })))).toEqual(none)
  })

  it('says whether "Connect GitHub" is set up (tracker 13.4)', async () => {
    expect(await getProviders(fetchReturning(json(200, { github: false, githubConnect: true })))).toEqual({ github: false, githubConnect: true })
  })
})
