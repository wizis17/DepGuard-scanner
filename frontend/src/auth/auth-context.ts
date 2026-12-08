import { createContext, use } from 'react'
import type { User } from '../api/auth'

export type AuthState = { status: 'checking' } | { status: 'signed-in'; user: User } | { status: 'signed-out' }

export interface AuthContextValue {
  state: AuthState
  /** Call after a successful sign-in or sign-up; the server has already set the cookie. */
  signedIn(user: User): void
  /** Ends the session on the server. false: the server could not be reached, still signed in. */
  signOut(): Promise<boolean>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = use(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
