export type ServiceState = 'up' | 'down' | 'unknown'

export interface HealthResult {
  api: ServiceState
  database: ServiceState
}

/** true when the request reached the server and it answered 2xx. */
async function answersOk(fetchImpl: typeof fetch, url: string): Promise<boolean> {
  try {
    const response = await fetchImpl(url)
    return response.ok
  } catch {
    return false
  }
}

/**
 * Asks the backend's two health endpoints (guide §15) whether the API and the
 * database are reachable. Never throws: failures become 'down'. If the API itself
 * is down, the database state can't be known.
 */
export async function checkHealth(fetchImpl: typeof fetch = fetch): Promise<HealthResult> {
  if (!(await answersOk(fetchImpl, '/api/health'))) {
    return { api: 'down', database: 'unknown' }
  }
  const databaseUp = await answersOk(fetchImpl, '/api/health/db')
  return { api: 'up', database: databaseUp ? 'up' : 'down' }
}
