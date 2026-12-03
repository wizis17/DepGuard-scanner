import { describe, expect, it } from 'vitest'
import { checkHealth } from './health'

/** A fake fetch that answers each URL with the given status (or throws for 'network-error'). */
function fakeFetch(answers: Record<string, number | 'network-error'>): typeof fetch {
  return async (input) => {
    const url = String(input)
    const answer = answers[url]
    if (answer === undefined) throw new Error(`unexpected request to ${url}`)
    if (answer === 'network-error') throw new TypeError('Failed to fetch')
    return new Response('{}', { status: answer })
  }
}

describe('checkHealth', () => {
  it('reports the API and database as up when both health endpoints answer 200', async () => {
    const result = await checkHealth(fakeFetch({ '/api/health': 200, '/api/health/db': 200 }))

    expect(result).toEqual({ api: 'up', database: 'up' })
  })

  it('reports the database as down when /api/health/db answers 503', async () => {
    const result = await checkHealth(fakeFetch({ '/api/health': 200, '/api/health/db': 503 }))

    expect(result).toEqual({ api: 'up', database: 'down' })
  })

  it('reports the API as down, and the database as unknown, when the request fails', async () => {
    const result = await checkHealth(fakeFetch({ '/api/health': 'network-error' }))

    expect(result).toEqual({ api: 'down', database: 'unknown' })
  })

  it('reports the API as down when the dev proxy answers with an error status', async () => {
    // Vite's proxy answers 5xx itself when the backend is not running.
    const result = await checkHealth(fakeFetch({ '/api/health': 502 }))

    expect(result).toEqual({ api: 'down', database: 'unknown' })
  })

  it('reports the database as down when its check fails at the network level', async () => {
    const result = await checkHealth(
      fakeFetch({ '/api/health': 200, '/api/health/db': 'network-error' }),
    )

    expect(result).toEqual({ api: 'up', database: 'down' })
  })
})
