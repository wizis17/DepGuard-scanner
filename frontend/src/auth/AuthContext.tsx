import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getCurrentUser, signOut as requestSignOut, type User } from '../api/auth'
import { AuthContext, type AuthContextValue, type AuthState } from './auth-context'

/**
 * Knows who is signed in. The session cookie is httpOnly, so the page can't read it;
 * on load we ask the server (GET /api/auth/me) instead. Read it with useAuth().
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'checking' })

  useEffect(() => {
    let current = true
    void getCurrentUser().then((user) => {
      if (current) setState(user ? { status: 'signed-in', user } : { status: 'signed-out' })
    })
    return () => {
      current = false
    }
  }, [])

  // Stable functions, so pages can list them as effect dependencies without refetching.
  const signedIn = useCallback((user: User) => setState({ status: 'signed-in', user }), [])
  const sessionEnded = useCallback(() => setState({ status: 'signed-out' }), [])
  const signOut = useCallback(async () => {
    const ok = await requestSignOut()
    if (ok) setState({ status: 'signed-out' })
    return ok
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, signedIn, signOut, sessionEnded }),
    [state, signedIn, signOut, sessionEnded],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}
