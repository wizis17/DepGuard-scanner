export interface User {
  id: string
  name: string
  email: string
}

export interface FieldError {
  field: string
  message: string
}

/** Why a sign-in or sign-up did not work (status codes from guide §15). */
export type AuthFailure =
  | { kind: 'invalid'; details: FieldError[] } // 400
  | { kind: 'wrong-credentials' } // 401 from /login
  | { kind: 'email-taken' } // 409 from /register
  | { kind: 'rate-limited'; message: string } // 429
  | { kind: 'unavailable' } // network error or 5xx

export type AuthResult = { ok: true; user: User } | ({ ok: false } & AuthFailure)

export interface NewAccount {
  name: string
  email: string
  password: string
}

async function postCredentials(fetchImpl: typeof fetch, url: string, body: object): Promise<AuthResult> {
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, kind: 'unavailable' }
  }

  // The session itself travels in the httpOnly cookie; the body only carries the user.
  const data = (await response.json().catch(() => ({}))) as { user?: User; error?: string; details?: FieldError[] }
  if (response.ok && data.user) return { ok: true, user: data.user }
  switch (response.status) {
    case 400:
      return { ok: false, kind: 'invalid', details: data.details ?? [] }
    case 401:
      return { ok: false, kind: 'wrong-credentials' }
    case 409:
      return { ok: false, kind: 'email-taken' }
    case 429:
      return { ok: false, kind: 'rate-limited', message: data.error ?? 'Too many attempts. Try again later.' }
    default:
      return { ok: false, kind: 'unavailable' }
  }
}

export function signIn(email: string, password: string, fetchImpl: typeof fetch = fetch) {
  return postCredentials(fetchImpl, '/api/auth/login', { email, password })
}

export function signUp({ name, email, password }: NewAccount, fetchImpl: typeof fetch = fetch) {
  return postCredentials(fetchImpl, '/api/auth/register', { name, email, password })
}

/** The signed-in user, or null when there is no valid session or the API can't be reached. */
export async function getCurrentUser(fetchImpl: typeof fetch = fetch): Promise<User | null> {
  try {
    const response = await fetchImpl('/api/auth/me')
    if (!response.ok) return null
    const data = (await response.json()) as { user?: User }
    return data.user ?? null
  } catch {
    return null
  }
}

/**
 * Asks the server to clear the session cookie. false means the request never got through,
 * so the cookie may still be valid and the user is still signed in.
 */
export async function signOut(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl('/api/auth/logout', { method: 'POST' })
    return response.ok || response.status === 401
  } catch {
    return false
  }
}

/**
 * Tracker 13.3 (D48): the sign-in options the server offers. "Continue with GitHub" only appears
 * when the server has a GitHub OAuth app set up; any failure means no button.
 */
export async function getProviders(fetchImpl: typeof fetch = fetch): Promise<Providers> {
  const none = { github: false, githubConnect: false }
  try {
    const response = await fetchImpl('/api/auth/providers')
    if (!response.ok) return none
    const body = (await response.json()) as { github?: unknown; githubConnect?: unknown }
    return { github: body.github === true, githubConnect: body.githubConnect === true }
  } catch {
    return none
  }
}

/** `githubConnect`: "Connect GitHub" for scanning your own repos is set up (tracker 13.4, D49). */
export interface Providers {
  github: boolean
  githubConnect: boolean
}
