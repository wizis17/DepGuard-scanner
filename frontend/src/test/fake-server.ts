import { vi } from 'vitest'

interface Account {
  user: { id: string; name: string; email: string }
  password: string
}

type Handler = (body: Record<string, string>) => Response | 'network-error'

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/**
 * Replaces `fetch` with a tiny in-memory version of the auth API (same status codes and
 * bodies as backend/src/modules/auth). `override('POST /api/auth/login', ...)` forces a
 * specific answer, e.g. a 429 or a network error.
 */
export function fakeServer({ signedIn = false } = {}) {
  const kavtheng: Account = {
    user: { id: 'u1', name: 'Tang KavTheng', email: 'kavtheng@example.com' },
    password: 'correct-horse-1',
  }
  const accounts = new Map([[kavtheng.user.email, kavtheng]])
  let session: Account['user'] | null = signedIn ? kavtheng.user : null
  const overrides = new Map<string, Handler>()
  const requests: string[] = []

  const routes: Record<string, Handler> = {
    'GET /api/health': () => json(200, { status: 'ok' }),
    'GET /api/health/db': () => json(200, { status: 'ok', database: 'connected' }),
    'GET /api/auth/me': () => (session ? json(200, { user: session }) : json(401, { error: 'Sign in required' })),
    'POST /api/auth/login': ({ email, password }) => {
      const account = accounts.get(email?.trim().toLowerCase() ?? '')
      if (!account || account.password !== password) return json(401, { error: 'Incorrect email or password' })
      session = account.user
      return json(200, { user: session })
    },
    'POST /api/auth/register': ({ name, email, password }) => {
      const key = email.trim().toLowerCase()
      if (accounts.has(key)) return json(409, { error: 'An account with this email already exists' })
      const account = { user: { id: `u${accounts.size + 1}`, name: name.trim(), email: key }, password }
      accounts.set(key, account)
      session = account.user
      return json(201, { user: session })
    },
    'POST /api/auth/logout': () => {
      if (!session) return json(401, { error: 'Sign in required' })
      session = null
      return new Response(null, { status: 204 })
    },
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const route = `${init?.method ?? 'GET'} ${String(input)}`
      requests.push(route)
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, string>) : {}
      const handler = overrides.get(route) ?? routes[route]
      const answer = handler ? handler(body) : json(404, { error: 'Not found' })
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
    get session() {
      return session
    },
  }
}
