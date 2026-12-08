import { Navigate, Outlet } from 'react-router'
import { useAuth } from './auth-context'

function CheckingSession() {
  return (
    <p role="status" className="grid min-h-dvh place-items-center text-muted">
      Loading…
    </p>
  )
}

/** Pages behind sign-in. Signed-out visitors go to /sign-in. */
export function RequireAuth() {
  const { state } = useAuth()
  if (state.status === 'checking') return <CheckingSession />
  if (state.status === 'signed-out') return <Navigate to="/sign-in" replace />
  return <Outlet />
}

/** Sign-in and sign-up. A signed-in user goes straight to their projects. */
export function SignedOutOnly() {
  const { state } = useAuth()
  if (state.status === 'checking') return <CheckingSession />
  if (state.status === 'signed-in') return <Navigate to="/projects" replace />
  return <Outlet />
}
